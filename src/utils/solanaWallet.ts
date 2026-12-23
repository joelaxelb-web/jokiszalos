import bs58 from 'bs58';
import type { Transaction } from '@solana/web3.js';
import {
  classifyEip6963WalletKind,
  deteksiSemuaWalletEVM,
  getDiscoveredEip6963Wallets,
  type DiscoveredEip6963Wallet,
} from '../security/walletDiscovery';
import {
  buatPesanSIWx,
  loginEVMWallet,
  loginSolanaWallet,
} from '../security/multiWalletAuth';
import type {
  PumpFunChainId,
  SavedWalletLoginRecord,
  WalletProfileState,
  WalletProviderType,
} from '../types/solana';

export {
  deteksiSemuaWalletEVM,
  getDiscoveredEip6963Wallets,
  buatPesanSIWx,
  loginEVMWallet,
  loginSolanaWallet,
  type DiscoveredEip6963Wallet,
};

export type ExtensionWalletType =
  | 'phantom'
  | 'solflare'
  | 'backpack'
  | 'bitget'
  | 'okx'
  | 'trust'
  | 'solana_generic';
export type EvmWalletType =
  | 'metamask'
  | 'rabby'
  | 'okx'
  | 'coinbase'
  | 'evm'
  | 'phantom'
  | 'bitget'
  | 'trust';
export type EvmChainKey =
  | 'ethereum'
  | 'base'
  | 'bsc'
  | 'arbitrum'
  | 'polygon'
  | 'avalanche'
  | 'optimism'
  | 'elysium'
  | 'hyperevm'
  | 'ink'
  | 'arc';

export interface SolanaPublicKeyLike {
  toString(): string;
  toBase58?: () => string;
  toBytes?: () => Uint8Array;
}

export interface SolanaWalletProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBitKeep?: boolean;
  isBitget?: boolean;
  isBitgetWallet?: boolean;
  providers?: SolanaWalletProvider[];
  publicKey?: SolanaPublicKeyLike;
  isConnected?: boolean;
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey?: SolanaPublicKeyLike } | void>;
  disconnect?: () => Promise<void>;
  signMessage?: (
    message: Uint8Array,
    display?: 'utf8' | 'hex'
  ) => Promise<{ signature: Uint8Array | ArrayBuffer | number[] | { data?: number[] } } | Uint8Array | ArrayBuffer | number[] | string>;
  signTransaction?: (transaction: Transaction) => Promise<Transaction>;
  signAndSendTransaction?: (
    transaction: Transaction,
    options?: { skipPreflight?: boolean }
  ) => Promise<{ signature: string } | string>;
}

interface WalletStandardAccount {
  address: string;
  publicKey?: Uint8Array;
  chains?: string[];
  features?: string[];
}

interface WalletStandardWallet {
  name?: string;
  chains?: string[];
  accounts?: WalletStandardAccount[];
  features?: Record<
    string,
    {
      connect?: (input?: { silent?: boolean }) => Promise<{ accounts: WalletStandardAccount[] }>;
      disconnect?: () => Promise<void>;
      signMessage?: (
        ...inputs: Array<{ account: WalletStandardAccount; message: Uint8Array }>
      ) => Promise<Array<{ signature: Uint8Array }>>;
      signTransaction?: (
        ...inputs: Array<{ account: WalletStandardAccount; transaction: Uint8Array }>
      ) => Promise<Array<{ signedTransaction: Uint8Array }>>;
      signAndSendTransaction?: (
        ...inputs: Array<{ account: WalletStandardAccount; transaction: Uint8Array; chain?: string }>
      ) => Promise<Array<{ signature: Uint8Array }>>;
    }
  >;
}

export interface Eip1193Provider {
  isMetaMask?: boolean;
  isRabby?: boolean;
  isPhantom?: boolean;
  isBitKeep?: boolean;
  isBitget?: boolean;
  isBitgetWallet?: boolean;
  isOkxWallet?: boolean;
  isOKExWallet?: boolean;
  isCoinbaseWallet?: boolean;
  isTrust?: boolean;
  isTrustWallet?: boolean;
  providers?: Eip1193Provider[];
  selectedAddress?: string | null;
  chainId?: string;
  request: (args: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<unknown>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
}

declare global {
  interface Window {
    phantom?: {
      solana?: SolanaWalletProvider;
      ethereum?: Eip1193Provider;
    };
    solflare?: SolanaWalletProvider;
    backpack?: {
      solana?: SolanaWalletProvider;
      ethereum?: Eip1193Provider;
    } & SolanaWalletProvider;
    rabby?: Eip1193Provider;
    bitkeep?: {
      solana?: SolanaWalletProvider;
      ethereum?: Eip1193Provider;
    };
    bitget?: {
      solana?: SolanaWalletProvider;
      ethereum?: Eip1193Provider;
    };
    bitgetWallet?: {
      solana?: SolanaWalletProvider;
      ethereum?: Eip1193Provider;
    };
    okxwallet?: Eip1193Provider & { solana?: SolanaWalletProvider };
    trustwallet?: {
      ethereum?: Eip1193Provider;
      solana?: SolanaWalletProvider;
    };
    coinbaseWalletExtension?: Eip1193Provider;
    ethereum?: Eip1193Provider;
    solana?: SolanaWalletProvider;
  }
  interface Navigator {
    wallets?: Array<
      | ((api: { register: (...wallets: WalletStandardWallet[]) => void }) => void)
      | { get?: () => WalletStandardWallet[] }
      | WalletStandardWallet
    >;
  }
}

export type InAppWalletId =
  | 'phantom'
  | 'metamask'
  | 'okx'
  | 'coinbase'
  | 'trust'
  | 'bitget'
  | 'solflare'
  | 'universal';

export interface WalletEnvironmentDiagnostics {
  inIframe: boolean;
  isMobile: boolean;
  isAndroid: boolean;
  isIos: boolean;
  isInWalletBrowser: boolean;
  inAppWalletId: InAppWalletId | null;
  inAppWalletLabel: string | null;
  currentUrl: string;
  phantomBrowseUrl: string;
}

export function getWalletEnvironmentDiagnostics(): WalletEnvironmentDiagnostics {
  if (typeof window === 'undefined') {
    return {
      inIframe: false,
      isMobile: false,
      isAndroid: false,
      isIos: false,
      isInWalletBrowser: false,
      inAppWalletId: null,
      inAppWalletLabel: null,
      currentUrl: '',
      phantomBrowseUrl: 'https://phantom.app',
    };
  }
  let inIframe = false;
  try {
    inIframe = window.self !== window.top;
  } catch {
    inIframe = true;
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const uaLower = ua.toLowerCase();
  const isAndroid = /android/i.test(ua);
  const isIos = /iphone|ipad|ipod/i.test(ua);
  const isMobile = /android|iphone|ipad|ipod|mobile/i.test(ua);
  const currentUrl = window.location.href;
  const phantomBrowseUrl = `https://phantom.app/ul/browse/${encodeURIComponent(
    currentUrl
  )}?ref=${encodeURIComponent(window.location.origin)}`;

  let inAppWalletId: InAppWalletId | null = null;
  let inAppWalletLabel: string | null = null;

  if (uaLower.includes('phantom') || (isMobile && Boolean(window.phantom?.solana || window.phantom?.ethereum))) {
    inAppWalletId = 'phantom';
    inAppWalletLabel = 'Phantom';
  } else if (
    uaLower.includes('okapp') ||
    uaLower.includes('okx') ||
    uaLower.includes('okex') ||
    (isMobile && Boolean(window.okxwallet))
  ) {
    inAppWalletId = 'okx';
    inAppWalletLabel = 'OKX Wallet';
  } else if (uaLower.includes('solflare') || (isMobile && Boolean(window.solflare))) {
    inAppWalletId = 'solflare';
    inAppWalletLabel = 'Solflare';
  } else if (
    uaLower.includes('bitkeep') ||
    uaLower.includes('bitget') ||
    (isMobile && Boolean(window.bitget?.solana || window.bitkeep?.solana || window.bitgetWallet?.solana))
  ) {
    inAppWalletId = 'bitget';
    inAppWalletLabel = 'Bitget Wallet';
  } else if (
    uaLower.includes('trust') ||
    (isMobile && Boolean(window.trustwallet || window.ethereum?.isTrust || window.ethereum?.isTrustWallet))
  ) {
    inAppWalletId = 'trust';
    inAppWalletLabel = 'Trust Wallet';
  } else if (
    uaLower.includes('metamaskmobile') ||
    (isMobile && Boolean(window.ethereum?.isMetaMask && !window.phantom?.ethereum && !window.okxwallet))
  ) {
    inAppWalletId = 'metamask';
    inAppWalletLabel = 'MetaMask';
  } else if (
    uaLower.includes('coinbasewallet') ||
    (isMobile && Boolean(window.coinbaseWalletExtension || window.ethereum?.isCoinbaseWallet))
  ) {
    inAppWalletId = 'coinbase';
    inAppWalletLabel = 'Coinbase Wallet';
  } else if (isMobile && Boolean(window.solana || window.ethereum)) {
    inAppWalletId = 'universal';
    inAppWalletLabel = 'Mobile Wallet Browser';
  }

  const isInWalletBrowser = Boolean(
    inAppWalletId ||
      (isMobile && (window.solana || window.ethereum || window.phantom || window.okxwallet || window.solflare))
  );

  return {
    inIframe,
    isMobile,
    isAndroid,
    isIos,
    isInWalletBrowser,
    inAppWalletId,
    inAppWalletLabel,
    currentUrl,
    phantomBrowseUrl,
  };
}

const walletStandardRegistry = new Map<string, WalletStandardWallet>();
let walletStandardListenerBound = false;
let lastWalletStandardReadyAt = 0;
const invokedNavigatorCallbacks = new WeakSet<object>();

const walletStandardRegisterApi = {
  register: (...wallets: WalletStandardWallet[]) => {
    for (const w of wallets) registerWalletStandardInstance(w);
  },
};

function registerWalletStandardInstance(wallet: WalletStandardWallet | null | undefined) {
  if (!wallet || typeof wallet !== 'object' || !wallet.name) return;
  const chains = wallet.chains ?? [];
  const isSolanaWallet =
    chains.length === 0 || chains.some((c) => String(c).toLowerCase().includes('solana'));
  if (!isSolanaWallet) return;
  walletStandardRegistry.set(String(wallet.name).toLowerCase(), wallet);
}

function scanNavigatorWallets() {
  try {
    const navWallets = navigator.wallets;
    if (Array.isArray(navWallets)) {
      for (const entry of navWallets) {
        if (typeof entry === 'function') {
          if (invokedNavigatorCallbacks.has(entry)) continue;
          invokedNavigatorCallbacks.add(entry);
          try {
            entry(walletStandardRegisterApi);
          } catch {
            // Ignore malformed registration callback
          }
        } else if (entry && typeof entry === 'object' && 'get' in entry && typeof entry.get === 'function') {
          for (const w of entry.get()) registerWalletStandardInstance(w);
        } else {
          registerWalletStandardInstance(entry as WalletStandardWallet);
        }
      }
    }
  } catch {
    // Ignore navigator.wallets access restrictions
  }
}

function dispatchWalletStandardReady(force = false) {
  const now = Date.now();
  if (force && now - lastWalletStandardReadyAt < 2500) {
    return;
  }
  if (!force && lastWalletStandardReadyAt > 0) {
    return;
  }
  lastWalletStandardReadyAt = now;
  try {
    window.dispatchEvent(
      new CustomEvent('wallet-standard:app-ready', { detail: walletStandardRegisterApi })
    );
  } catch {
    // Ignore if environment restricts custom event dispatch
  }
}

function ensureWalletStandardDiscovery() {
  if (typeof window === 'undefined') return;
  if (!walletStandardListenerBound) {
    walletStandardListenerBound = true;
    window.addEventListener('wallet-standard:register-wallet', ((event: Event) => {
      const custom = event as CustomEvent<(api: typeof walletStandardRegisterApi) => void>;
      if (typeof custom.detail === 'function') {
        try {
          custom.detail(walletStandardRegisterApi);
        } catch {
          // Ignore malformed wallet registration callback
        }
      }
    }) as EventListener);

    dispatchWalletStandardReady(false);
    scanNavigatorWallets();
  }
}

function getWalletStandardProvider(type: ExtensionWalletType): WalletStandardWallet | null {
  ensureWalletStandardDiscovery();
  for (const [name, wallet] of walletStandardRegistry.entries()) {
    if (type === 'phantom' && name.includes('phantom')) return wallet;
    if (type === 'solflare' && name.includes('solflare')) return wallet;
    if (type === 'backpack' && name.includes('backpack')) return wallet;
    if (type === 'bitget' && (name.includes('bitget') || name.includes('bitkeep'))) return wallet;
    if (type === 'okx' && name.includes('okx')) return wallet;
    if (type === 'trust' && name.includes('trust')) return wallet;
    if (type === 'solana_generic') return wallet;
  }
  return null;
}

function isBitgetFlagged(p: SolanaWalletProvider | undefined | null): boolean {
  if (!p) return false;
  return Boolean(p.isBitKeep || p.isBitget || p.isBitgetWallet);
}

export function getWalletProvider(type: ExtensionWalletType): SolanaWalletProvider | null {
  if (typeof window === 'undefined') return null;

  if (type === 'phantom') {
    if (window.phantom?.solana && typeof window.phantom.solana.connect === 'function') {
      return window.phantom.solana;
    }
    const providersArrayFast = Array.isArray(window.solana?.providers)
      ? window.solana.providers
      : [];
    const fromArray = providersArrayFast.find(
      (p) => p.isPhantom && !isBitgetFlagged(p) && !p.isSolflare && typeof p.connect === 'function'
    );
    if (fromArray) return fromArray;
    if (
      window.solana?.isPhantom &&
      !isBitgetFlagged(window.solana) &&
      !window.solana.isSolflare &&
      typeof window.solana.connect === 'function'
    ) {
      return window.solana;
    }
    return null;
  }

  ensureWalletStandardDiscovery();

  const providersArray = Array.isArray(window.solana?.providers)
    ? window.solana.providers
    : [];

  if (type === 'solflare') {
    if (window.solflare && typeof window.solflare.connect === 'function') {
      return window.solflare;
    }
    const fromArray = providersArray.find((p) => p.isSolflare && typeof p.connect === 'function');
    if (fromArray) return fromArray;
    if (window.solana?.isSolflare && typeof window.solana.connect === 'function') {
      return window.solana;
    }
    return null;
  }

  if (type === 'backpack') {
    if (window.backpack?.solana && typeof window.backpack.solana.connect === 'function') {
      return window.backpack.solana;
    }
    if (window.backpack && typeof window.backpack.connect === 'function') {
      return window.backpack;
    }
    return null;
  }

  if (type === 'bitget') {
    if (window.bitget?.solana && typeof window.bitget.solana.connect === 'function') {
      return window.bitget.solana;
    }
    if (window.bitkeep?.solana && typeof window.bitkeep.solana.connect === 'function') {
      return window.bitkeep.solana;
    }
    if (window.bitgetWallet?.solana && typeof window.bitgetWallet.solana.connect === 'function') {
      return window.bitgetWallet.solana;
    }
    const fromArray = providersArray.find((p) => isBitgetFlagged(p) && typeof p.connect === 'function');
    if (fromArray) return fromArray;
    if (isBitgetFlagged(window.solana) && typeof window.solana?.connect === 'function') {
      return window.solana!;
    }
    return null;
  }

  if (type === 'okx') {
    if (window.okxwallet?.solana && typeof window.okxwallet.solana.connect === 'function') {
      return window.okxwallet.solana;
    }
    const fromArray = providersArray.find(
      (p) =>
        Boolean((p as SolanaWalletProvider & { isOkxWallet?: boolean }).isOkxWallet) &&
        typeof p.connect === 'function'
    );
    if (fromArray) return fromArray;
    if (
      window.solana &&
      (window.solana as SolanaWalletProvider & { isOkxWallet?: boolean }).isOkxWallet &&
      typeof window.solana.connect === 'function'
    ) {
      return window.solana;
    }
    return null;
  }

  if (type === 'trust') {
    if (window.trustwallet?.solana && typeof window.trustwallet.solana.connect === 'function') {
      return window.trustwallet.solana;
    }
    if (
      window.solana &&
      (window.solana as SolanaWalletProvider & { isTrust?: boolean; isTrustWallet?: boolean }) &&
      ((window.solana as SolanaWalletProvider & { isTrust?: boolean }).isTrust ||
        (window.solana as SolanaWalletProvider & { isTrustWallet?: boolean }).isTrustWallet) &&
      typeof window.solana.connect === 'function'
    ) {
      return window.solana;
    }
    return null;
  }

  if (type === 'solana_generic') {
    if (window.solana && typeof window.solana.connect === 'function') {
      return window.solana;
    }
    if (providersArray[0] && typeof providersArray[0].connect === 'function') {
      return providersArray[0];
    }
    return null;
  }

  return null;
}

const eip6963Registry = new Map<string, { name: string; rdns: string; uuid: string; provider: Eip1193Provider }>();
let eip6963ListenerBound = false;
let lastEip6963RequestAt = 0;

function syncEip6963FromSecurityRegistry(list: DiscoveredEip6963Wallet[]) {
  for (const item of list) {
    eip6963Registry.set(item.info.uuid, {
      name: item.info.name,
      rdns: item.info.rdns,
      uuid: item.info.uuid,
      provider: item.provider as Eip1193Provider,
    });
  }
}

function ensureEip6963Discovery(forceRequest = false) {
  if (typeof window === 'undefined') return;
  if (!eip6963ListenerBound) {
    eip6963ListenerBound = true;
    lastEip6963RequestAt = Date.now();
    deteksiSemuaWalletEVM((wallets) => {
      syncEip6963FromSecurityRegistry(wallets);
    });
  } else if (forceRequest && Date.now() - lastEip6963RequestAt >= 2500) {
    lastEip6963RequestAt = Date.now();
    try {
      window.dispatchEvent(new Event('eip6963:requestProvider'));
    } catch {
      // Ignore dispatch restrictions
    }
  }
  syncEip6963FromSecurityRegistry(getDiscoveredEip6963Wallets());
}

export function getEvmProvider(type: EvmWalletType): Eip1193Provider | null {
  if (typeof window === 'undefined') return null;

  ensureEip6963Discovery(false);

  // Prioritize verified EIP-6963 providers first to eliminate window.ethereum spoofing & conflicts
  for (const entry of eip6963Registry.values()) {
    const kind = classifyEip6963WalletKind(entry.rdns, entry.name);
    if (type === kind && type !== 'evm') {
      return entry.provider;
    }
  }

  if (type === 'phantom') {
    if (window.phantom?.ethereum && typeof window.phantom.ethereum.request === 'function') {
      return window.phantom.ethereum;
    }
  }

  const ethProviders = Array.isArray(window.ethereum?.providers)
    ? window.ethereum.providers
    : window.ethereum
    ? [window.ethereum]
    : [];

  if (type === 'metamask') {
    const mm = ethProviders.find(
      (p) => p.isMetaMask && !p.isRabby && !p.isPhantom && !p.isBitKeep && !p.isBitget && !p.isOkxWallet
    );
    if (mm) return mm;
  }

  if (type === 'rabby') {
    if (window.rabby && typeof window.rabby.request === 'function') return window.rabby;
    const rb = ethProviders.find((p) => p.isRabby);
    if (rb) return rb;
  }

  if (type === 'phantom') {
    const ph = ethProviders.find((p) => p.isPhantom);
    if (ph) return ph;
  }

  if (type === 'bitget') {
    const direct =
      window.bitget?.ethereum ?? window.bitkeep?.ethereum ?? window.bitgetWallet?.ethereum;
    if (direct && typeof direct.request === 'function') return direct;
    const bg = ethProviders.find((p) => p.isBitget || p.isBitKeep || p.isBitgetWallet);
    if (bg) return bg;
  }

  if (type === 'okx') {
    if (window.okxwallet && typeof window.okxwallet.request === 'function') return window.okxwallet;
    const okx = ethProviders.find((p) => p.isOkxWallet || p.isOKExWallet);
    if (okx) return okx;
  }

  if (type === 'coinbase') {
    if (window.coinbaseWalletExtension && typeof window.coinbaseWalletExtension.request === 'function') {
      return window.coinbaseWalletExtension;
    }
    const cb = ethProviders.find((p) => p.isCoinbaseWallet);
    if (cb) return cb;
  }

  if (type === 'trust') {
    if (window.trustwallet?.ethereum && typeof window.trustwallet.ethereum.request === 'function') {
      return window.trustwallet.ethereum;
    }
    const tw = ethProviders.find((p) => p.isTrust || p.isTrustWallet);
    if (tw) return tw;
  }

  if (type === 'evm') {
    const first = Array.from(eip6963Registry.values())[0];
    if (first) return first.provider;
    if (window.trustwallet?.ethereum && typeof window.trustwallet.ethereum.request === 'function') {
      return window.trustwallet.ethereum;
    }
    if (window.ethereum && typeof window.ethereum.request === 'function') return window.ethereum;
    if (window.okxwallet && typeof window.okxwallet.request === 'function') return window.okxwallet;
  }

  return null;
}

export interface DetectedWalletsState {
  phantom: boolean;
  solflare: boolean;
  backpack: boolean;
  bitget: boolean;
  okxSolana: boolean;
  trustSolana: boolean;
  solanaAny: boolean;
  metamask: boolean;
  rabby: boolean;
  okx: boolean;
  coinbase: boolean;
  phantomEvm: boolean;
  bitgetEvm: boolean;
  trust: boolean;
  evmAny: boolean;
}

export function detectPhantomInstalledOnly(): { phantom: boolean; phantomEvm: boolean } {
  if (typeof window === 'undefined') {
    return { phantom: false, phantomEvm: false };
  }
  let phantomStd = false;
  for (const name of walletStandardRegistry.keys()) {
    if (name.includes('phantom')) {
      phantomStd = true;
      break;
    }
  }
  let phantomEvmCached = Boolean(
    window.phantom?.ethereum && typeof window.phantom.ethereum.request === 'function'
  );
  if (!phantomEvmCached) {
    for (const entry of eip6963Registry.values()) {
      if (entry.rdns.includes('phantom') || entry.name.toLowerCase().includes('phantom')) {
        phantomEvmCached = true;
        break;
      }
    }
  }
  return {
    phantom: phantomStd || getWalletProvider('phantom') !== null,
    phantomEvm: phantomEvmCached,
  };
}

export function scheduleIdleWork(
  task: () => void,
  options?: { timeoutMs?: number; delayMs?: number }
): () => void {
  if (typeof window === 'undefined') return () => {};
  const delayMs = options?.delayMs ?? 60;
  const timeoutMs = options?.timeoutMs ?? 500;
  let cancelled = false;
  let timerId: number | null = null;
  let idleId: number | null = null;

  const ric = (
    window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    }
  ).requestIdleCallback;

  timerId = window.setTimeout(() => {
    timerId = null;
    if (cancelled) return;
    if (typeof ric === 'function') {
      idleId = ric(
        () => {
          idleId = null;
          if (!cancelled) task();
        },
        { timeout: timeoutMs }
      );
    } else {
      task();
    }
  }, delayMs);

  return () => {
    cancelled = true;
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
    if (idleId !== null) {
      const cic = (
        window as Window & {
          cancelIdleCallback?: (id: number) => void;
        }
      ).cancelIdleCallback;
      cic?.(idleId);
      idleId = null;
    }
  };
}

let nonPhantomWarmupDone = false;

export function isNonPhantomDiscoveryReady(): boolean {
  return nonPhantomWarmupDone;
}

export function initializeNonPhantomProvidersDeferred(
  onReady?: (state: DetectedWalletsState) => void,
  options?: { initialDelayMs?: number }
): () => void {
  if (typeof window === 'undefined') return () => {};
  let cancelled = false;
  let cancelStep1: (() => void) | null = null;
  let cancelStep2: (() => void) | null = null;
  let cancelStep3: (() => void) | null = null;

  if (nonPhantomWarmupDone) {
    cancelStep3 = scheduleIdleWork(
      () => {
        if (!cancelled) {
          onReady?.(detectInstalledWallets());
        }
      },
      { delayMs: 20, timeoutMs: 250 }
    );
    return () => {
      cancelled = true;
      cancelStep3?.();
    };
  }

  // Step 1: Wallet Standard registration (non-Phantom Solana wallets) in idle slice
  cancelStep1 = scheduleIdleWork(
    () => {
      if (cancelled) return;
      ensureWalletStandardDiscovery();
      // Step 2: EIP-6963 registration (MetaMask, Bitget, OKX, Coinbase) in next idle slice
      cancelStep2 = scheduleIdleWork(
        () => {
          if (cancelled) return;
          ensureEip6963Discovery(false);
          // Step 3: Read combined state after extension announcement callbacks settle
          cancelStep3 = scheduleIdleWork(
            () => {
              if (cancelled) return;
              nonPhantomWarmupDone = true;
              onReady?.(detectInstalledWallets());
            },
            { delayMs: 120, timeoutMs: 400 }
          );
        },
        { delayMs: 45, timeoutMs: 350 }
      );
    },
    { delayMs: options?.initialDelayMs ?? 120, timeoutMs: 500 }
  );

  return () => {
    cancelled = true;
    cancelStep1?.();
    cancelStep2?.();
    cancelStep3?.();
  };
}

export function detectInstalledWallets(): DetectedWalletsState {
  ensureEip6963Discovery(false);
  nonPhantomWarmupDone = true;
  const phantom =
    getWalletProvider('phantom') !== null || getWalletStandardProvider('phantom') !== null;
  const solflare =
    getWalletProvider('solflare') !== null || getWalletStandardProvider('solflare') !== null;
  const backpack =
    getWalletProvider('backpack') !== null || getWalletStandardProvider('backpack') !== null;
  const bitget =
    getWalletProvider('bitget') !== null || getWalletStandardProvider('bitget') !== null;
  const okxSolana =
    getWalletProvider('okx') !== null || getWalletStandardProvider('okx') !== null;
  const trustSolana =
    getWalletProvider('trust') !== null || getWalletStandardProvider('trust') !== null;
  const solanaAny =
    phantom ||
    solflare ||
    backpack ||
    bitget ||
    okxSolana ||
    trustSolana ||
    getWalletProvider('solana_generic') !== null ||
    getWalletStandardProvider('solana_generic') !== null;

  const metamask = getEvmProvider('metamask') !== null;
  const rabby = getEvmProvider('rabby') !== null;
  const okx = getEvmProvider('okx') !== null;
  const coinbase = getEvmProvider('coinbase') !== null;
  const phantomEvm = getEvmProvider('phantom') !== null;
  const bitgetEvm = getEvmProvider('bitget') !== null;
  const trust = getEvmProvider('trust') !== null;
  const evmAny =
    metamask ||
    rabby ||
    okx ||
    coinbase ||
    phantomEvm ||
    bitgetEvm ||
    trust ||
    getEvmProvider('evm') !== null;
  return {
    phantom,
    solflare,
    backpack,
    bitget,
    okxSolana,
    trustSolana,
    solanaAny,
    metamask,
    rabby,
    okx,
    coinbase,
    phantomEvm,
    bitgetEvm,
    trust,
    evmAny,
  };
}

export function refreshWalletDiscovery(): DetectedWalletsState {
  if (typeof window !== 'undefined') {
    ensureWalletStandardDiscovery();
    dispatchWalletStandardReady(true);
    scanNavigatorWallets();
    ensureEip6963Discovery(true);
  }
  return detectInstalledWallets();
}

export function subscribeWalletDetection(onUpdate: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  // Note: Does NOT force synchronous discovery here when caller defers non-Phantom init;
  // listeners simply observe any delayed extension injections and debounce notifications.
  const events = [
    'solana#initialized',
    'phantom#initialized',
    'solflare#initialized',
    'bitkeep#initialized',
    'bitget#initialized',
    'bitgetWallet#initialized',
    'ethereum#initialized',
    'eip6963:announceProvider',
    'wallet-standard:register-wallet',
    'focus',
  ];
  let scheduledTimer: number | null = null;
  const scheduleNotify = () => {
    if (scheduledTimer !== null) return;
    scheduledTimer = window.setTimeout(() => {
      scheduledTimer = null;
      scanNavigatorWallets();
      onUpdate();
    }, 120);
  };
  const handler = () => {
    scheduleNotify();
  };
  for (const ev of events) {
    window.addEventListener(ev, handler);
  }
  const visHandler = () => {
    if (document.visibilityState === 'visible') {
      scheduleNotify();
    }
  };
  document.addEventListener('visibilitychange', visHandler);
  return () => {
    if (scheduledTimer !== null) {
      window.clearTimeout(scheduledTimer);
      scheduledTimer = null;
    }
    for (const ev of events) {
      window.removeEventListener(ev, handler);
    }
    document.removeEventListener('visibilitychange', visHandler);
  };
}

export function isValidSolanaAddress(address: string): boolean {
  try {
    const trimmed = address.trim();
    if (!trimmed) return false;
    const decoded = bs58.decode(trimmed);
    return decoded.length === 32;
  } catch {
    return false;
  }
}

export function isValidEvmAddress(address: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(address.trim());
}

export function isValidMoveOrSuiAddress(address: string): boolean {
  const trimmed = address.trim();
  return /^0x[0-9a-fA-F]{1,64}::[A-Za-z0-9_]+::[A-Za-z0-9_<>]+$/.test(trimmed) || /^0x[0-9a-fA-F]{64}$/.test(trimmed);
}

export function isValidTonAddress(address: string): boolean {
  return /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(address.trim());
}

export function isValidSupportedAddress(address: string): boolean {
  return (
    isValidSolanaAddress(address) ||
    isValidEvmAddress(address) ||
    isValidMoveOrSuiAddress(address) ||
    isValidTonAddress(address)
  );
}

export function shortenAddress(address: string, chars = 4): string {
  if (!address || address.length <= chars * 2 + 3) return address;
  return `${address.slice(0, chars)}...${address.slice(-chars)}`;
}

const SOL_NATIVE_MINT = 'So11111111111111111111111111111111111111112';

/**
 * Generates a direct Jupiter DEX swap URL with the target coin mint pre-selected.
 * Trade execution remains strictly manual inside Jupiter Wallet / Jupiter DEX for user safety.
 */
export const DEFAULT_JUPITER_ENTRY_SOL = 0.01;

export function buildJupiterSwapUrl(params: {
  action: 'buy' | 'sell';
  mint: string;
  pairAddress?: string;
  amountSol?: number | null;
}): string {
  const targetMint = params.mint.trim();
  if (!targetMint || targetMint === SOL_NATIVE_MINT) {
    return `https://jup.ag/swap?sell=${SOL_NATIVE_MINT}&buy=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`;
  }
  const inputMint = params.action === 'buy' ? SOL_NATIVE_MINT : targetMint;
  const outputMint = params.action === 'buy' ? targetMint : SOL_NATIVE_MINT;
  const query = new URLSearchParams({
    sell: inputMint,
    buy: outputMint,
    inputMint,
    outputMint,
  });
  const effectiveSol =
    params.action === 'buy'
      ? params.amountSol === undefined
        ? DEFAULT_JUPITER_ENTRY_SOL
        : params.amountSol
      : null;
  if (
    typeof effectiveSol === 'number' &&
    Number.isFinite(effectiveSol) &&
    effectiveSol > 0
  ) {
    const lamports = Math.round(effectiveSol * 1e9);
    if (lamports > 0) {
      query.set('inAmount', String(lamports));
      query.set('amount', String(effectiveSol));
    }
  }
  if (params.pairAddress && params.pairAddress.trim()) {
    query.set('pool', params.pairAddress.trim());
  }
  return `https://jup.ag/swap?${query.toString()}`;
}

export interface PumpFunChainMeta {
  id: PumpFunChainId;
  label: string;
  shortLabel: string;
  nativeSymbol: string;
  badgeClass: string;
}

export const PUMPFUN_CHAIN_LIST: PumpFunChainMeta[] = [
  {
    id: 'all',
    label: 'All Chains',
    shortLabel: 'ALL',
    nativeSymbol: 'MULTI',
    badgeClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
  {
    id: 'solana',
    label: 'Solana',
    shortLabel: 'SOL',
    nativeSymbol: 'SOL',
    badgeClass: 'border-purple-500/40 bg-purple-500/15 text-purple-300',
  },
  {
    id: 'ethereum',
    label: 'Ethereum',
    shortLabel: 'ETH',
    nativeSymbol: 'ETH',
    badgeClass: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300',
  },
  {
    id: 'base',
    label: 'Base',
    shortLabel: 'BASE',
    nativeSymbol: 'ETH',
    badgeClass: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  },
  {
    id: 'bsc',
    label: 'BNB Chain',
    shortLabel: 'BSC',
    nativeSymbol: 'BNB',
    badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  },
  {
    id: 'elysium',
    label: 'Elysium',
    shortLabel: 'ELYS',
    nativeSymbol: 'LAVA',
    badgeClass: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200',
  },
  {
    id: 'hyperevm',
    label: 'HyperEVM',
    shortLabel: 'HYPE',
    nativeSymbol: 'HYPE',
    badgeClass: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
  },
  {
    id: 'arbitrum',
    label: 'Arbitrum',
    shortLabel: 'ARB',
    nativeSymbol: 'ETH',
    badgeClass: 'border-blue-500/40 bg-blue-500/15 text-blue-300',
  },
  {
    id: 'polygon',
    label: 'Polygon',
    shortLabel: 'POL',
    nativeSymbol: 'POL',
    badgeClass: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
  },
  {
    id: 'avalanche',
    label: 'Avalanche',
    shortLabel: 'AVAX',
    nativeSymbol: 'AVAX',
    badgeClass: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  },
  {
    id: 'optimism',
    label: 'Optimism',
    shortLabel: 'OP',
    nativeSymbol: 'ETH',
    badgeClass: 'border-red-500/40 bg-red-500/15 text-red-300',
  },
  {
    id: 'sui',
    label: 'Sui',
    shortLabel: 'SUI',
    nativeSymbol: 'SUI',
    badgeClass: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  },
  {
    id: 'ton',
    label: 'TON',
    shortLabel: 'TON',
    nativeSymbol: 'TON',
    badgeClass: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
  },
  {
    id: 'unichain',
    label: 'Unichain',
    shortLabel: 'UNI',
    nativeSymbol: 'ETH',
    badgeClass: 'border-pink-500/40 bg-pink-500/15 text-pink-300',
  },
  {
    id: 'berachain',
    label: 'Berachain',
    shortLabel: 'BERA',
    nativeSymbol: 'BERA',
    badgeClass: 'border-yellow-500/40 bg-yellow-500/15 text-yellow-200',
  },
  {
    id: 'sonic',
    label: 'Sonic',
    shortLabel: 'S',
    nativeSymbol: 'S',
    badgeClass: 'border-teal-500/40 bg-teal-500/15 text-teal-200',
  },
  {
    id: 'abstract',
    label: 'Abstract',
    shortLabel: 'ABS',
    nativeSymbol: 'ETH',
    badgeClass: 'border-lime-500/40 bg-lime-500/15 text-lime-200',
  },
  {
    id: 'monad',
    label: 'Monad',
    shortLabel: 'MON',
    nativeSymbol: 'MON',
    badgeClass: 'border-purple-400/40 bg-purple-500/15 text-purple-200',
  },
  {
    id: 'cronos',
    label: 'Cronos',
    shortLabel: 'CRO',
    nativeSymbol: 'CRO',
    badgeClass: 'border-slate-500/40 bg-slate-500/15 text-slate-200',
  },
  {
    id: 'linea',
    label: 'Linea',
    shortLabel: 'LINEA',
    nativeSymbol: 'ETH',
    badgeClass: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200',
  },
  {
    id: 'blast',
    label: 'Blast',
    shortLabel: 'BLAST',
    nativeSymbol: 'ETH',
    badgeClass: 'border-yellow-400/40 bg-yellow-500/15 text-yellow-200',
  },
  {
    id: 'arc',
    label: 'Arc',
    shortLabel: 'ARC',
    nativeSymbol: 'ARC',
    badgeClass: 'border-teal-500/40 bg-teal-500/15 text-teal-300',
  },
  {
    id: 'ink',
    label: 'Ink',
    shortLabel: 'INK',
    nativeSymbol: 'ETH',
    badgeClass: 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-300',
  },
];

export function normalizeCanonicalChainId(raw?: string): string {
  const c = (raw ?? '').trim().toLowerCase();
  if (!c) return '';
  if (c === 'eth') return 'ethereum';
  if (c === 'bnb') return 'bsc';
  if (c === 'avax') return 'avalanche';
  if (c === 'matic' || c === 'polygon_pos') return 'polygon';
  if (c === 'arb') return 'arbitrum';
  if (c === 'op') return 'optimism';
  if (c === 'hyperliquid' || c === 'hyperevm') return 'hyperevm';
  if (c === 'sui-network') return 'sui';
  return c;
}

export function getPumpFunChainMeta(chainId?: string, address?: string): PumpFunChainMeta {
  const normalized = normalizeCanonicalChainId(chainId);
  if (normalized) {
    const matched = PUMPFUN_CHAIN_LIST.find((c) => c.id === normalized);
    if (matched) return matched;
    if (normalized !== 'all') {
      const label = normalized.charAt(0).toUpperCase() + normalized.slice(1);
      const shortLabel = normalized.replace(/[^a-z0-9]/gi, '').slice(0, 5).toUpperCase() || 'CHAIN';
      const nativeSymbol =
        normalized === 'sui'
          ? 'SUI'
          : normalized === 'ton'
          ? 'TON'
          : normalized === 'aptos'
          ? 'APT'
          : normalized === 'tron'
          ? 'TRX'
          : normalized === 'xrpl'
          ? 'XRP'
          : normalized === 'seiv2' || normalized === 'sei'
          ? 'SEI'
          : normalized === 'pulsechain'
          ? 'PLS'
          : normalized === 'celo'
          ? 'CELO'
          : normalized === 'mantle'
          ? 'MNT'
          : 'ETH';
      return {
        id: normalized,
        label,
        shortLabel,
        nativeSymbol,
        badgeClass: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200',
      };
    }
  }
  const cleanAddr = address?.trim() ?? '';
  if (cleanAddr.includes('::')) {
    return PUMPFUN_CHAIN_LIST.find((c) => c.id === 'sui')!;
  }
  if (/^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(cleanAddr)) {
    return PUMPFUN_CHAIN_LIST.find((c) => c.id === 'ton')!;
  }
  if (/^0x[0-9a-fA-F]{40}$/.test(cleanAddr)) {
    return PUMPFUN_CHAIN_LIST.find((c) => c.id === 'ethereum')!;
  }
  return PUMPFUN_CHAIN_LIST.find((c) => c.id === 'solana')!;
}

export function buildPumpFunTradeUrl(mint: string, chainId?: string): string {
  const targetMint = mint.trim();
  const chain = normalizeCanonicalChainId(chainId);
  if (!targetMint || targetMint === SOL_NATIVE_MINT) {
    return 'https://pump.fun/board';
  }
  if (chain && chain !== 'solana') {
    return `https://pump.fun/coin/${encodeURIComponent(targetMint)}?chain=${encodeURIComponent(chain)}`;
  }
  return `https://pump.fun/coin/${encodeURIComponent(targetMint)}`;
}

export function buildChainDexTradeUrl(params: {
  action: 'buy' | 'sell';
  mint: string;
  pairAddress?: string;
  chainId?: string;
  dexUrl?: string;
  amountSol?: number | null;
}): string {
  const chain = normalizeCanonicalChainId(params.chainId);
  const targetMint = params.mint.trim();
  // Solana coins prioritize Jupiter directly
  if (!chain || chain === 'solana') {
    return buildJupiterSwapUrl({
      action: params.action,
      mint: targetMint,
      pairAddress: params.pairAddress,
      amountSol: params.amountSol,
    });
  }
  // Cross-chain tokens (Elysium, ETH, BNB/BSC, Base, etc.) route directly to Pump.fun
  return buildPumpFunTradeUrl(targetMint, chain);
}

export function isPumpFunToken(params: {
  mint?: string;
  dexId?: string;
  url?: string;
  chainId?: string;
}): boolean {
  const mintLower = (params.mint ?? '').trim().toLowerCase();
  const dexLower = (params.dexId ?? '').trim().toLowerCase();
  const urlLower = (params.url ?? '').trim().toLowerCase();
  return (
    mintLower.endsWith('pump') ||
    dexLower.includes('pump') ||
    urlLower.includes('pump.fun')
  );
}

export function getChainDexLabel(chainId?: string, address?: string): string {
  const chain = getPumpFunChainMeta(chainId, address).id;
  if (chain === 'solana') return 'Jupiter';
  return 'Pump.fun';
}

const EXPLORER_LABEL_MAP: Record<string, string> = {
  solana: 'Solscan',
  ethereum: 'Etherscan',
  base: 'BaseScan',
  bsc: 'BscScan',
  elysium: 'ElysiumScan',
  hyperevm: 'HyperEVMScan',
  arbitrum: 'Arbiscan',
  polygon: 'PolygonScan',
  avalanche: 'SnowScan',
  optimism: 'OP Etherscan',
  sui: 'Suiscan',
  ton: 'Tonviewer',
  unichain: 'Uniscan',
  berachain: 'Berascan',
  sonic: 'SonicScan',
  abstract: 'Abscan',
  monad: 'MonadVision',
  cronos: 'Cronoscan',
  linea: 'Lineascan',
  blast: 'Blastscan',
  ink: 'InkScan',
};

export function getChainExplorerLabel(chainId?: string, address?: string): string {
  const chain = String(getPumpFunChainMeta(chainId, address).id);
  return EXPLORER_LABEL_MAP[chain] ?? 'Explorer';
}

const EVM_EXPLORER_BASE_MAP: Record<string, string> = {
  base: 'https://basescan.org',
  ethereum: 'https://etherscan.io',
  bsc: 'https://bscscan.com',
  elysium: 'https://blockscout.l1.elysiumchain.tech',
  hyperevm: 'https://hyperevmscan.io',
  arbitrum: 'https://arbiscan.io',
  polygon: 'https://polygonscan.com',
  avalanche: 'https://snowscan.xyz',
  optimism: 'https://optimistic.etherscan.io',
  unichain: 'https://uniscan.xyz',
  berachain: 'https://berascan.com',
  sonic: 'https://sonicscan.org',
  abstract: 'https://abscan.org',
  monad: 'https://monadvision.com',
  cronos: 'https://cronoscan.com',
  linea: 'https://lineascan.build',
  blast: 'https://blastscan.io',
  ink: 'https://explorer.inkonchain.com',
};

export function buildChainExplorerAccountUrl(
  address: string,
  chainId?: string,
  fallbackUrl?: string
): string {
  const addr = address.trim();
  const chain = String(getPumpFunChainMeta(chainId, addr).id);
  if (chain === 'solana') return `https://solscan.io/account/${encodeURIComponent(addr)}`;
  if (chain === 'sui') {
    return addr.includes('::')
      ? `https://suiscan.xyz/mainnet/coin/${encodeURIComponent(addr)}`
      : `https://suiscan.xyz/mainnet/account/${encodeURIComponent(addr)}`;
  }
  if (chain === 'ton') return `https://tonviewer.com/${encodeURIComponent(addr)}`;
  const evmBase = EVM_EXPLORER_BASE_MAP[chain];
  if (evmBase) return `${evmBase}/address/${encodeURIComponent(addr)}`;
  return fallbackUrl && fallbackUrl.startsWith('http')
    ? fallbackUrl
    : `https://dexscreener.com/${encodeURIComponent(chain)}/${encodeURIComponent(addr)}`;
}

export function buildChainExplorerTxUrl(
  txHash: string,
  chainId?: string,
  fallbackUrl?: string
): string {
  const hash = txHash.trim();
  const inferredChain =
    chainId && chainId.trim()
      ? String(getPumpFunChainMeta(chainId).id)
      : hash.startsWith('0x')
      ? 'ethereum'
      : 'solana';
  if (inferredChain === 'solana' && !hash.startsWith('0x')) {
    return `https://solscan.io/tx/${encodeURIComponent(hash)}`;
  }
  if (inferredChain === 'sui') return `https://suiscan.xyz/mainnet/tx/${encodeURIComponent(hash)}`;
  if (inferredChain === 'ton') return `https://tonviewer.com/transaction/${encodeURIComponent(hash)}`;
  const evmBase = EVM_EXPLORER_BASE_MAP[inferredChain];
  if (evmBase) return `${evmBase}/tx/${encodeURIComponent(hash)}`;
  return fallbackUrl && fallbackUrl.startsWith('http')
    ? fallbackUrl
    : `https://dexscreener.com/search?q=${encodeURIComponent(hash)}`;
}

export class WalletPartialConnectError extends Error {
  connectedAddress?: string;
  providerType: WalletProviderType;
  constructor(message: string, providerType: ExtensionWalletType, connectedAddress?: string) {
    super(message);
    this.name = 'WalletPartialConnectError';
    this.providerType = normalizeWalletProviderForSession(providerType, false);
    this.connectedAddress = connectedAddress;
  }
}

export function getProviderDisplayName(type: ExtensionWalletType): string {
  if (type === 'phantom') return 'Phantom Wallet';
  if (type === 'backpack') return 'Backpack Wallet';
  if (type === 'bitget') return 'Bitget Wallet';
  if (type === 'okx') return 'OKX Wallet';
  if (type === 'trust') return 'Trust Wallet';
  if (type === 'solana_generic') return 'Mobile Solana Wallet';
  return 'Solflare Wallet';
}

function getProviderShortName(type: ExtensionWalletType): string {
  if (type === 'phantom') return 'Phantom';
  if (type === 'backpack') return 'Backpack';
  if (type === 'bitget') return 'Bitget Wallet';
  if (type === 'okx') return 'OKX Wallet';
  if (type === 'trust') return 'Trust Wallet';
  if (type === 'solana_generic') return 'Solana Wallet';
  return 'Solflare';
}

export function normalizeWalletProviderForSession(
  raw: ExtensionWalletType | EvmWalletType | WalletProviderType,
  isEvm = false
): WalletProviderType {
  if (raw === 'trust') return 'trust';
  if (raw === 'rabby') return 'rabby';
  if (raw === 'backpack') return 'backpack';
  if (raw === 'solana_generic') return 'phantom';
  if (!isEvm && raw === 'evm') return 'phantom';
  return raw as WalletProviderType;
}

function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMsg: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(timeoutMsg)), ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function normalizeSignatureToBase58(signResult: unknown): string | null {
  if (!signResult) return null;
  if (typeof signResult === 'string') {
    const trimmed = signResult.trim();
    if (!trimmed) return null;
    if (/^[0-9a-fA-F]{128}$/.test(trimmed)) {
      const bytes = new Uint8Array(64);
      for (let i = 0; i < 64; i++) {
        bytes[i] = parseInt(trimmed.slice(i * 2, i * 2 + 2), 16);
      }
      return bs58.encode(bytes);
    }
    if (/[+/=]/.test(trimmed)) {
      try {
        const binary = atob(trimmed);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        return bs58.encode(bytes);
      } catch {
        // Fall through to returning raw string
      }
    }
    return trimmed;
  }
  if (signResult instanceof Uint8Array) {
    return bs58.encode(signResult);
  }
  if (ArrayBuffer.isView(signResult)) {
    return bs58.encode(
      new Uint8Array(signResult.buffer, signResult.byteOffset, signResult.byteLength)
    );
  }
  if (
    signResult instanceof ArrayBuffer ||
    Object.prototype.toString.call(signResult) === '[object ArrayBuffer]'
  ) {
    return bs58.encode(new Uint8Array(signResult as ArrayBuffer));
  }
  if (Array.isArray(signResult)) {
    return bs58.encode(new Uint8Array(signResult));
  }
  if (typeof signResult === 'object') {
    const obj = signResult as {
      signature?: unknown;
      data?: number[];
      length?: unknown;
      [idx: number]: unknown;
    };
    if (obj.signature !== undefined) {
      return normalizeSignatureToBase58(obj.signature);
    }
    if (Array.isArray(obj.data)) {
      return bs58.encode(new Uint8Array(obj.data));
    }
    if (typeof obj.length === 'number' && obj.length > 0 && obj.length <= 256) {
      const bytes = new Uint8Array(obj.length);
      for (let i = 0; i < obj.length; i++) {
        bytes[i] = Number(obj[i]) & 0xff;
      }
      return bs58.encode(bytes);
    }
  }
  return null;
}

function isUserRejectedError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  const errObj = err as { code?: number; error?: { code?: number } } | null;
  const code = errObj?.code ?? errObj?.error?.code;
  return (
    code === 4001 ||
    msg.includes('user rejected') ||
    msg.includes('rejected the request') ||
    msg.includes('declined') ||
    msg.includes('denied') ||
    msg.includes('cancelled') ||
    msg.includes('canceled')
  );
}

function extractAddressFromPublicKey(pk: SolanaPublicKeyLike | undefined | null): string | null {
  if (!pk) return null;
  const addr = typeof pk.toBase58 === 'function' ? pk.toBase58() : pk.toString();
  return isValidSolanaAddress(addr) ? addr : null;
}

async function connectInjectedProviderSpecific(
  provider: SolanaWalletProvider,
  providerType: ExtensionWalletType,
  label: string
): Promise<string> {
  // Fast-path if already connected with valid publicKey
  if (provider.isConnected) {
    const existingAddr = extractAddressFromPublicKey(provider.publicKey);
    if (existingAddr) return existingAddr;
  }

  // Bitget Wallet (and legacy BitKeep) specific connection lifecycle
  if (providerType === 'bitget') {
    let connectResult: { publicKey?: SolanaPublicKeyLike } | void;
    try {
      connectResult = await withTimeout(
        provider.connect(),
        25_000,
        `Connection to ${label} timed out. Open the ${label} extension, ensure the Solana network is active, and approve the connection.`
      );
    } catch (bitgetErr) {
      if (isUserRejectedError(bitgetErr)) {
        throw new Error(`Connection request was cancelled in the ${label} extension.`);
      }
      const existingAddr = extractAddressFromPublicKey(provider.publicKey);
      if (existingAddr) return existingAddr;

      try {
        await new Promise((r) => window.setTimeout(r, 150));
        connectResult = await withTimeout(
          provider.connect({ onlyIfTrusted: false }),
          25_000,
          `Connection to ${label} timed out. Ensure ${label} is unlocked and a Solana account is available.`
        );
      } catch (retryErr) {
        if (isUserRejectedError(retryErr)) {
          throw new Error(`Connection request was cancelled in the ${label} extension.`);
        }
        const detail =
          retryErr instanceof Error ? retryErr.message : 'Bitget Wallet extension did not respond.';
        throw new Error(`Failed to connect ${label}: ${detail}`);
      }
    }

    let pk =
      (connectResult && typeof connectResult === 'object' && 'publicKey' in connectResult
        ? connectResult.publicKey
        : undefined) ?? provider.publicKey;

    if (!pk) {
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => window.setTimeout(r, 60));
        if (provider.publicKey) {
          pk = provider.publicKey;
          break;
        }
      }
    }

    const resolvedAddr = extractAddressFromPublicKey(pk);
    if (!resolvedAddr) {
      throw new Error(
        `Failed to read public key from ${label}. Ensure your Solana account is active & the extension is unlocked.`
      );
    }
    return resolvedAddr;
  }

  // Phantom & Solflare injected connection flow (never call disconnect() before retrying connect())
  let connectResult: { publicKey?: SolanaPublicKeyLike } | void;
  try {
    connectResult = await withTimeout(
      provider.connect({ onlyIfTrusted: false }),
      25_000,
      `Connection to ${label} timed out. Open the ${label} extension popup to approve the connection, then try again.`
    );
  } catch (firstErr) {
    if (isUserRejectedError(firstErr)) {
      throw new Error(`Connection request was cancelled in the ${label} extension.`);
    }
    if (provider.publicKey) {
      connectResult = { publicKey: provider.publicKey };
    } else {
      try {
        await new Promise((r) => window.setTimeout(r, 150));
        connectResult = await withTimeout(
          provider.connect(),
          25_000,
          `Connection to ${label} timed out. Make sure the ${label} extension is unlocked.`
        );
      } catch (retryErr) {
        if (isUserRejectedError(retryErr)) {
          throw new Error(`Connection request was cancelled in the ${label} extension.`);
        }
        if (provider.publicKey) {
          connectResult = { publicKey: provider.publicKey };
        } else {
          const detail =
            retryErr instanceof Error ? retryErr.message : 'Failed to connect to wallet provider.';
          throw new Error(`Failed to connect ${label}: ${detail}`);
        }
      }
    }
  }

  let publicKeyObj =
    (connectResult && typeof connectResult === 'object' && 'publicKey' in connectResult
      ? connectResult.publicKey
      : undefined) ?? provider.publicKey;

  if (!publicKeyObj) {
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => window.setTimeout(r, 50));
      if (provider.publicKey) {
        publicKeyObj = provider.publicKey;
        break;
      }
    }
  }

  const addr = extractAddressFromPublicKey(publicKeyObj);
  if (!addr) {
    throw new Error(`Failed to read public key from ${label}. Ensure a Solana account is active in the extension.`);
  }
  return addr;
}

export async function safeParseJsonResponse<T>(
  res: Response,
  fallbackError: string
): Promise<T> {
  const raw = await res.text();
  const trimmed = raw.trimStart();
  const looksLikeHtml =
    trimmed.startsWith('<') ||
    trimmed.toLowerCase().startsWith('<!doctype');

  if (looksLikeHtml) {
    if (!res.ok) {
      throw new Error(`${fallbackError} (HTTP ${res.status}).`);
    }
    throw new Error(
      'Server returned an HTML page instead of JSON (the server may be restarting or the API route is not ready yet).'
    );
  }

  let parsed: unknown = null;
  if (trimmed.length > 0) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error(
        res.ok
          ? 'Server response is not valid JSON.'
          : `${fallbackError} (HTTP ${res.status}).`
      );
    }
  }

  if (!res.ok) {
    const errObj =
      parsed && typeof parsed === 'object' ? (parsed as { error?: string }) : {};
    throw new Error(errObj.error || `${fallbackError} (HTTP ${res.status}).`);
  }

  return (parsed ?? {}) as T;
}

/**
 * Attempts a non-intrusive silent reconnect for existing Phantom/Solflare/Bitget sessions
 * during RPC portfolio refresh without prompting unwanted extension popups.
 */
export async function trySilentReconnectProvider(
  providerType: WalletProviderType,
  isEvm?: boolean
): Promise<{ reconnected: boolean; address?: string }> {
  if (providerType === 'manual') return { reconnected: false };

  if (
    isEvm ||
    providerType === 'metamask' ||
    providerType === 'okx' ||
    providerType === 'coinbase' ||
    providerType === 'evm'
  ) {
    const ethProv = getEvmProvider(providerType as EvmWalletType);
    if (!ethProv) return { reconnected: false };
    try {
      const accounts = (await withTimeout(
        ethProv.request({ method: 'eth_accounts' }),
        1_800,
        'Timeout reconnect EVM'
      )) as string[];
      const addr = Array.isArray(accounts) ? accounts[0] : '';
      if (addr && isValidEvmAddress(addr)) {
        return { reconnected: true, address: addr };
      }
    } catch {
      // Non-fatal silent reconnect
    }
    return { reconnected: false };
  }

  const provider = getWalletProvider(providerType as ExtensionWalletType);
  if (provider) {
    const existing = extractAddressFromPublicKey(provider.publicKey);
    if (provider.isConnected && existing) {
      return { reconnected: true, address: existing };
    }
    try {
      if (providerType === 'bitget') {
        if (provider.isConnected) {
          await withTimeout(provider.connect(), 1_800, 'Timeout reconnect Bitget');
        }
      } else {
        await withTimeout(
          provider.connect({ onlyIfTrusted: true }),
          1_800,
          `Timeout silent reconnect ${providerType}`
        );
      }
      const resolved = extractAddressFromPublicKey(provider.publicKey);
      if (resolved) return { reconnected: true, address: resolved };
    } catch {
      // Non-fatal: silent reconnect failed, caller falls back to existing address
    }
  }

  const standardWallet = getWalletStandardProvider(providerType as ExtensionWalletType);
  const connectFeature = standardWallet?.features?.['standard:connect']?.connect;
  if (connectFeature) {
    try {
      const res = await withTimeout(
        connectFeature({ silent: true }),
        1_800,
        'Timeout Wallet Standard silent reconnect'
      );
      const accAddr = res.accounts?.[0]?.address ?? standardWallet?.accounts?.[0]?.address;
      if (accAddr && isValidSolanaAddress(accAddr)) {
        return { reconnected: true, address: accAddr };
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return { reconnected: false };
}

interface CachedAuthNonce {
  nonce: string;
  nonceToken?: string;
  expiresAt: number;
}

let cachedAuthNonce: CachedAuthNonce | null = null;
let noncePrefetchInFlight: Promise<CachedAuthNonce | null> | null = null;

export async function prefetchAuthNonce(): Promise<CachedAuthNonce | null> {
  const now = Date.now();
  if (cachedAuthNonce && cachedAuthNonce.expiresAt - now > 20_000) {
    return cachedAuthNonce;
  }
  if (noncePrefetchInFlight) {
    return noncePrefetchInFlight;
  }
  noncePrefetchInFlight = (async () => {
    try {
      const res = await fetch('/api/auth/nonce');
      const data = await safeParseJsonResponse<{
        nonce?: string;
        nonceToken?: string;
        expiresAt?: number;
      }>(res, 'Failed to fetch authentication nonce');
      if (data.nonce && data.expiresAt) {
        cachedAuthNonce = {
          nonce: data.nonce,
          nonceToken: data.nonceToken,
          expiresAt: data.expiresAt,
        };
        return cachedAuthNonce;
      }
      return null;
    } catch {
      return null;
    } finally {
      noncePrefetchInFlight = null;
    }
  })();
  return noncePrefetchInFlight;
}

function takeValidCachedNonce(): { nonce: string; nonceToken?: string } | null {
  if (!cachedAuthNonce) return null;
  if (cachedAuthNonce.expiresAt - Date.now() < 12_000) {
    cachedAuthNonce = null;
    return null;
  }
  const val = {
    nonce: cachedAuthNonce.nonce,
    nonceToken: cachedAuthNonce.nonceToken,
  };
  cachedAuthNonce = null;
  return val;
}

async function signWithWalletStandard(
  standardWallet: WalletStandardWallet,
  account: WalletStandardAccount,
  encodedMessage: Uint8Array,
  label: string
): Promise<string | null> {
  const signFeature = standardWallet.features?.['solana:signMessage']?.signMessage;
  if (!signFeature) {
    throw new Error(`${label} does not support the signMessage method.`);
  }
  let accountToUse = account;
  if (!accountToUse.publicKey && accountToUse.address && isValidSolanaAddress(accountToUse.address)) {
    accountToUse = {
      ...accountToUse,
      publicKey: bs58.decode(accountToUse.address),
    };
  }
  const outputs = await withTimeout(
    signFeature({ account: accountToUse, message: encodedMessage }),
    25_000,
    `Signature request in ${label} timed out.`
  );
  const firstOutput = Array.isArray(outputs) ? outputs[0] : outputs;
  return normalizeSignatureToBase58(firstOutput);
}

export async function connectAndAuthenticateWallet(
  providerType: ExtensionWalletType,
  options?: {
    preLoginWhales?: unknown[];
    onStep?: (stepText: string) => void;
  }
): Promise<{
  address: string;
  signature: string;
  siwxVerified?: boolean;
  siwxStandard?: 'CAIP-122';
  verified: boolean;
  verifiedAt: string;
  sessionToken?: string;
  profile?: WalletProfileState;
}> {
  const label = getProviderShortName(providerType);
  let provider = getWalletProvider(providerType);
  let standardWallet = getWalletStandardProvider(providerType);

  if (!provider && !standardWallet) {
    refreshWalletDiscovery();
    provider = getWalletProvider(providerType);
    standardWallet = getWalletStandardProvider(providerType);
  }

  if (!provider && !standardWallet) {
    for (let i = 0; i < 2; i++) {
      await new Promise((r) => window.setTimeout(r, 120));
      provider = getWalletProvider(providerType);
      standardWallet = getWalletStandardProvider(providerType);
      if (provider || standardWallet) break;
    }
  }

  if (!provider && !standardWallet) {
    const env = getWalletEnvironmentDiagnostics();
    if (env.inIframe) {
      throw new Error(
        `Browser blocked the ${label} extension inside this preview frame. Click "Open in New Tab" above so ${label} can connect directly.`
      );
    }
    if (env.isMobile && providerType === 'phantom') {
      throw new Error(
        `Phantom was not detected in this mobile browser. Open this page inside the Phantom app ("Open in Phantom Browser") or enter a wallet address manually.`
      );
    }
    const hint =
      providerType === 'bitget'
        ? ' Make sure the Bitget Wallet extension is installed, active in your browser, and the Solana network is enabled.'
        : '';
    throw new Error(
      `${label} wallet extension was not detected in this browser.${hint} Make sure ${label} is active & unlocked, then click "Refresh & Re-Detect", or enter a Solana wallet address manually.`
    );
  }

  // Warm nonce concurrently while user approves extension connect popup
  const nonceWarmPromise = !cachedAuthNonce ? prefetchAuthNonce() : Promise.resolve(cachedAuthNonce);

  options?.onStep?.(`Connecting ${label} (CAIP-122 SIWx)...`);

  let address = '';
  let standardAccount: WalletStandardAccount | null = null;
  let useStandardOnly = !provider;

  if (provider) {
    try {
      address = await connectInjectedProviderSpecific(provider, providerType, label);
    } catch (injectedErr) {
      if (isUserRejectedError(injectedErr) || !standardWallet) {
        throw injectedErr;
      }
      useStandardOnly = true;
    }
  }

  if (useStandardOnly && standardWallet) {
    const preConnectedAcc = standardWallet.accounts?.[0];
    if (preConnectedAcc?.address && isValidSolanaAddress(preConnectedAcc.address)) {
      standardAccount = preConnectedAcc;
      address = preConnectedAcc.address;
    } else {
      const connectFeature = standardWallet.features?.['standard:connect']?.connect;
      if (!connectFeature) {
        throw new Error(`${label} (Wallet Standard) is not ready to accept connections.`);
      }
      const res = await withTimeout(
        connectFeature({ silent: false }),
        25_000,
        `Connection to ${label} timed out. Please approve the connection in the extension.`
      );
      const acc = res.accounts?.[0] ?? standardWallet.accounts?.[0];
      if (!acc?.address) {
        throw new Error(`No active Solana account found in ${label}.`);
      }
      standardAccount = acc;
      address = acc.address;
    }
  } else if (standardWallet && !standardAccount) {
    standardAccount =
      standardWallet.accounts?.find((acc) => acc.address === address) ??
      standardWallet.accounts?.[0] ??
      (isValidSolanaAddress(address)
        ? { address, publicKey: bs58.decode(address) }
        : null);
  }

  if (!isValidSolanaAddress(address)) {
    throw new Error(`Invalid public key address from ${label} (${address || 'empty'}).`);
  }

  // Step 1: Consume warmed server nonce (0ms) & construct standard CAIP-122 SIWx message
  let usedNonceEntry = takeValidCachedNonce();
  let message = '';
  if (!usedNonceEntry) {
    const awaitedNonce = await nonceWarmPromise;
    if (awaitedNonce?.nonce) {
      usedNonceEntry = takeValidCachedNonce() ?? {
        nonce: awaitedNonce.nonce,
        nonceToken: awaitedNonce.nonceToken,
      };
    }
  }

  if (usedNonceEntry) {
    const siwxPayload = buatPesanSIWx({
      chainName: 'Solana',
      address,
      chainId: 'mainnet-beta',
      nonce: usedNonceEntry.nonce,
    });
    message = siwxPayload.message;
    void prefetchAuthNonce();
  } else {
    const challengeRes = await fetch('/api/auth/challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address,
        provider: getProviderDisplayName(providerType),
        standard: 'caip122',
      }),
    });
    const challengeData = await safeParseJsonResponse<{
      nonce: string;
      nonceToken?: string;
      message: string;
    }>(challengeRes, 'Failed to create authentication challenge');
    usedNonceEntry = {
      nonce: challengeData.nonce,
      nonceToken: challengeData.nonceToken,
    };
    message = challengeData.message;
  }

  const encodedMessage = new TextEncoder().encode(message);

  // Step 2: Immediate off-chain signMessage popup (CAIP-122 SIWx Read-Only)
  options?.onStep?.(
    `Approve the CAIP-122 SIWx signature in the ${label} popup (free, valid for 5 minutes)...`
  );
  let signatureBase58: string | null = null;
  try {
    if (!useStandardOnly && provider && typeof provider.signMessage === 'function') {
      let signResult: unknown;
      if (providerType === 'bitget') {
        try {
          signResult = await withTimeout(
            provider.signMessage(encodedMessage),
            25_000,
            `Signature request in ${label} timed out.`
          );
        } catch (bitgetSignErr) {
          if (isUserRejectedError(bitgetSignErr)) throw bitgetSignErr;
          signResult = await withTimeout(
            provider.signMessage(encodedMessage, 'utf8'),
            25_000,
            `Signature request in ${label} timed out.`
          );
        }
      } else {
        try {
          signResult = await withTimeout(
            provider.signMessage(encodedMessage, 'utf8'),
            25_000,
            `Signature request in ${label} timed out.`
          );
        } catch (signErr) {
          if (isUserRejectedError(signErr)) throw signErr;
          try {
            signResult = await withTimeout(
              provider.signMessage(encodedMessage),
              25_000,
              `Signature request in ${label} timed out.`
            );
          } catch (fallbackSignErr) {
            if (isUserRejectedError(fallbackSignErr)) throw fallbackSignErr;
            if (standardWallet && standardAccount) {
              signatureBase58 = await signWithWalletStandard(
                standardWallet,
                standardAccount,
                encodedMessage,
                label
              );
            } else {
              throw fallbackSignErr;
            }
          }
        }
      }
      if (!signatureBase58 && signResult !== undefined) {
        signatureBase58 = normalizeSignatureToBase58(signResult);
      }
    } else if (standardWallet && standardAccount) {
      signatureBase58 = await signWithWalletStandard(
        standardWallet,
        standardAccount,
        encodedMessage,
        label
      );
    } else {
      throw new Error(`${label} does not provide a signMessage function.`);
    }
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Failed to sign authentication challenge.';
    const friendly = isUserRejectedError(err)
      ? `Verification signature was cancelled in ${label}. You can retry verification or continue in watch-only mode with the detected address.`
      : `${label} wallet connected (${shortenAddress(address, 5)}), but message signing failed: ${rawMsg}`;
    throw new WalletPartialConnectError(friendly, providerType, address);
  }

  if (!signatureBase58) {
    throw new WalletPartialConnectError(
      `${label} wallet connected (${shortenAddress(address, 5)}), but the extension did not return a valid signature.`,
      providerType,
      address
    );
  }

  // Step 3: Single-request CAIP-122 Ed25519 verification + session creation + whale merge
  options?.onStep?.('Verifying CAIP-122 SIWx signature (Ed25519)...');
  let verifyRes: Response;
  try {
    verifyRes = await fetch('/api/auth/verify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address,
        signature: signatureBase58,
        provider: normalizeWalletProviderForSession(providerType, false),
        nonce: usedNonceEntry?.nonce ?? undefined,
        nonceToken: usedNonceEntry?.nonceToken ?? undefined,
        message,
        preLoginWhales: options?.preLoginWhales,
      }),
    });
  } catch {
    throw new WalletPartialConnectError(
      `${label} wallet connected (${shortenAddress(address, 5)}), but the connection to the verification server was interrupted.`,
      providerType,
      address
    );
  }

  // Self-heal once if pre-warmed nonce was invalidated by a server restart
  if (verifyRes.status === 401 && usedNonceEntry) {
    cachedAuthNonce = null;
    try {
      options?.onStep?.(`Refreshing ${label} CAIP-122 SIWx challenge...`);
      const freshChallengeRes = await fetch('/api/auth/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          address,
          provider: getProviderDisplayName(providerType),
          standard: 'caip122',
        }),
      });
      const freshChallenge = await safeParseJsonResponse<{
        nonce: string;
        nonceToken?: string;
        message: string;
      }>(freshChallengeRes, 'Failed to refresh authentication challenge');
      const freshEncoded = new TextEncoder().encode(freshChallenge.message);
      let freshSig: string | null = null;
      if (!useStandardOnly && provider && typeof provider.signMessage === 'function') {
        const res2 =
          providerType === 'bitget'
            ? await withTimeout(provider.signMessage(freshEncoded), 25_000, `Signature in ${label} timed out.`)
            : await withTimeout(provider.signMessage(freshEncoded, 'utf8'), 25_000, `Signature in ${label} timed out.`);
        freshSig = normalizeSignatureToBase58(res2);
      } else if (standardWallet && standardAccount) {
        freshSig = await signWithWalletStandard(standardWallet, standardAccount, freshEncoded, label);
      }
      if (freshSig) {
        signatureBase58 = freshSig;
        verifyRes = await fetch('/api/auth/verify', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            address,
            signature: signatureBase58,
            provider: normalizeWalletProviderForSession(providerType, false),
            nonce: freshChallenge.nonce,
            nonceToken: freshChallenge.nonceToken,
            message: freshChallenge.message,
            preLoginWhales: options?.preLoginWhales,
          }),
        });
      }
    } catch (retryErr) {
      if (isUserRejectedError(retryErr)) {
        throw new WalletPartialConnectError(
          `Verification signature was cancelled in ${label}. You can retry verification or continue in watch-only mode with the detected address.`,
          providerType,
          address
        );
      }
    }
  }

  let verifiedPayload: {
    verified: boolean;
    siwxVerified?: boolean;
    siwxStandard?: 'CAIP-122';
    address: string;
    verifiedAt: string;
    sessionToken?: string;
    profile?: WalletProfileState;
  };
  try {
    verifiedPayload = await safeParseJsonResponse<{
      verified: boolean;
      siwxVerified?: boolean;
      siwxStandard?: 'CAIP-122';
      address: string;
      verifiedAt: string;
      sessionToken?: string;
      profile?: WalletProfileState;
    }>(verifyRes, 'Server signature verification failed');
  } catch (verifyErr) {
    throw new WalletPartialConnectError(
      verifyErr instanceof Error ? verifyErr.message : 'Server signature verification failed.',
      providerType,
      address
    );
  }

  if (verifiedPayload.sessionToken) {
    setInMemorySessionToken(verifiedPayload.sessionToken);
  }

  return {
    address: verifiedPayload.address,
    signature: signatureBase58,
    siwxVerified: verifiedPayload.siwxVerified,
    siwxStandard: verifiedPayload.siwxStandard,
    verified: verifiedPayload.verified,
    verifiedAt: verifiedPayload.verifiedAt,
    sessionToken: verifiedPayload.sessionToken,
    profile: verifiedPayload.profile,
  };
}

const SOLANA_MEMO_PROGRAM_ID_STR = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Signs and submits a real Solana Mainnet Memo transaction on-chain (~0.000005 SOL network fee)
 * and verifies the confirmed transaction + nonce directly via Solana Mainnet RPC.
 */
export async function connectAndAuthenticateWalletOnChain(
  providerType: ExtensionWalletType,
  options?: {
    preLoginWhales?: unknown[];
    onStep?: (stepText: string) => void;
  }
): Promise<{
  address: string;
  signature: string;
  onChainTxSignature: string;
  onChainVerified: boolean;
  authMethod: 'onchain_tx';
  verified: boolean;
  verifiedAt: string;
  sessionToken?: string;
  profile?: WalletProfileState;
}> {
  const label = getProviderShortName(providerType);
  let provider = getWalletProvider(providerType);
  let standardWallet = getWalletStandardProvider(providerType);
  if (!provider && !standardWallet) {
    refreshWalletDiscovery();
    provider = getWalletProvider(providerType);
    standardWallet = getWalletStandardProvider(providerType);
  }
  if (!provider && !standardWallet) {
    for (let i = 0; i < 2; i++) {
      await new Promise((r) => window.setTimeout(r, 120));
      provider = getWalletProvider(providerType);
      standardWallet = getWalletStandardProvider(providerType);
      if (provider || standardWallet) break;
    }
  }

  if (!provider && !standardWallet) {
    throw new Error(
      `${label} wallet extension was not detected for on-chain signing.`
    );
  }

  options?.onStep?.(`Connecting ${label} for on-chain signing...`);
  let address = '';
  let standardAccount: WalletStandardAccount | null = null;
  let useStandardOnly = !provider;

  if (provider) {
    try {
      address = await connectInjectedProviderSpecific(provider, providerType, label);
    } catch (injectedErr) {
      if (isUserRejectedError(injectedErr) || !standardWallet) {
        throw injectedErr;
      }
      useStandardOnly = true;
    }
  }

  if (useStandardOnly && standardWallet) {
    const preConnectedAcc = standardWallet.accounts?.[0];
    if (preConnectedAcc?.address && isValidSolanaAddress(preConnectedAcc.address)) {
      standardAccount = preConnectedAcc;
      address = preConnectedAcc.address;
    } else {
      const connectFeature = standardWallet.features?.['standard:connect']?.connect;
      if (!connectFeature) throw new Error(`${label} is not ready to accept connections.`);
      const res = await withTimeout(
        connectFeature({ silent: false }),
        25_000,
        `Connection to ${label} timed out.`
      );
      const acc = res.accounts?.[0] ?? standardWallet.accounts?.[0];
      if (!acc?.address) throw new Error(`No active Solana account found in ${label}.`);
      standardAccount = acc;
      address = acc.address;
    }
  } else if (standardWallet && !standardAccount) {
    standardAccount =
      standardWallet.accounts?.find((acc) => acc.address === address) ??
      standardWallet.accounts?.[0] ??
      (isValidSolanaAddress(address)
        ? { address, publicKey: bs58.decode(address) }
        : null);
  }

  if (!isValidSolanaAddress(address)) {
    throw new Error(`Invalid public key address from ${label}.`);
  }

  // Get fresh server nonce + recent blockhash concurrently
  options?.onStep?.('Preparing on-chain Memo transaction & Solana Mainnet blockhash...');
  const [nonceData, bhRes] = await Promise.all([
    prefetchAuthNonce().then((n) => n ?? takeValidCachedNonce() ?? null),
    fetch('/api/solana/latest-blockhash'),
  ]);

  const activeNonce = takeValidCachedNonce() ?? nonceData;
  if (!activeNonce?.nonce) {
    throw new Error('Failed to fetch server nonce for on-chain authentication.');
  }
  void prefetchAuthNonce();

  const bhJson = await safeParseJsonResponse<{ blockhash: string }>(
    bhRes,
    'Failed to fetch Solana Mainnet blockhash'
  );

  const { PublicKey, Transaction, TransactionInstruction } = await import('@solana/web3.js');
  const payerPubKey = new PublicKey(address);
  const memoProgramId = new PublicKey(SOLANA_MEMO_PROGRAM_ID_STR);
  const memoPayload = `Quenvora-OnChain-Auth|wallet=${address}|nonce=${activeNonce.nonce}`;
  const tx = new Transaction();
  tx.recentBlockhash = bhJson.blockhash as import('@solana/web3.js').Transaction['recentBlockhash'];
  tx.feePayer = payerPubKey;
  tx.add(
    new TransactionInstruction({
      keys: [{ pubkey: payerPubKey, isSigner: true, isWritable: true }],
      programId: memoProgramId,
      data: new TextEncoder().encode(memoPayload) as unknown as Buffer,
    })
  );

  options?.onStep?.(
    `Approve the on-chain Memo transaction in the ${label} popup (~0.000005 SOL gas)...`
  );

  let txSignature = '';
  try {
    if (!useStandardOnly && provider && typeof provider.signTransaction === 'function') {
      const signedTx = await withTimeout(
        provider.signTransaction(tx),
        35_000,
        `On-chain transaction signing in ${label} timed out.`
      );
      const rawBytes = await Promise.resolve(signedTx.serialize());
      const sendRes = await fetch('/api/solana/send-raw-tx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signedTxBase64: uint8ToBase64(rawBytes) }),
      });
      const sendData = await safeParseJsonResponse<{ signature: string }>(
        sendRes,
        'Failed to broadcast on-chain transaction to Solana RPC'
      );
      txSignature = sendData.signature;
    } else if (!useStandardOnly && provider && typeof provider.signAndSendTransaction === 'function') {
      const res = await withTimeout(
        provider.signAndSendTransaction(tx),
        35_000,
        `Sign & send on-chain transaction in ${label} timed out.`
      );
      txSignature = typeof res === 'string' ? res : res?.signature ?? '';
    } else if (
      standardWallet &&
      standardAccount &&
      standardWallet.features?.['solana:signTransaction']?.signTransaction
    ) {
      const unsignedBytes = await Promise.resolve(
        tx.serialize({
          requireAllSignatures: false,
          verifySignatures: false,
        })
      );
      const outputs = await withTimeout(
        standardWallet.features['solana:signTransaction'].signTransaction({
          account: standardAccount,
          transaction: unsignedBytes,
        }),
        35_000,
        `On-chain signing in ${label} timed out.`
      );
      const signedBytes = outputs?.[0]?.signedTransaction;
      if (!signedBytes) throw new Error('Wallet did not return a signed transaction.');
      const sendRes = await fetch('/api/solana/send-raw-tx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signedTxBase64: uint8ToBase64(signedBytes) }),
      });
      const sendData = await safeParseJsonResponse<{ signature: string }>(
        sendRes,
        'Failed to broadcast on-chain transaction to Solana RPC'
      );
      txSignature = sendData.signature;
    } else {
      throw new Error(`${label} does not support Solana on-chain transaction signing yet.`);
    }
  } catch (err) {
    if (isUserRejectedError(err)) {
      throw new Error(`On-chain transaction signing was cancelled in ${label}.`);
    }
    const detail = err instanceof Error ? err.message : 'Failed to send on-chain transaction.';
    throw new Error(
      `On-chain signing failed: ${detail} (Ensure sufficient SOL balance for ~0.000005 SOL gas fee or use Off-Chain Ed25519 Signature).`
    );
  }

  if (!txSignature) {
    throw new Error('Transaction was signed but no signature was returned.');
  }

  options?.onStep?.('Confirming transaction proof directly on Solana Mainnet RPC...');
  const verifyRes = await fetch('/api/auth/verify-onchain', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      address,
      txSignature,
      provider: normalizeWalletProviderForSession(providerType, false),
      nonce: activeNonce.nonce,
      nonceToken: activeNonce.nonceToken,
      preLoginWhales: options?.preLoginWhales,
    }),
  });

  const verifiedPayload = await safeParseJsonResponse<{
    verified: boolean;
    onChainVerified: boolean;
    onChainTxSignature: string;
    authMethod: 'onchain_tx';
    address: string;
    verifiedAt: string;
    sessionToken?: string;
    profile?: WalletProfileState;
  }>(verifyRes, 'On-chain transaction verification failed');

  if (verifiedPayload.sessionToken) {
    setInMemorySessionToken(verifiedPayload.sessionToken);
  }

  return {
    address: verifiedPayload.address,
    signature: verifiedPayload.onChainTxSignature,
    onChainTxSignature: verifiedPayload.onChainTxSignature,
    onChainVerified: verifiedPayload.onChainVerified,
    authMethod: 'onchain_tx',
    verified: verifiedPayload.verified,
    verifiedAt: verifiedPayload.verifiedAt,
    sessionToken: verifiedPayload.sessionToken,
    profile: verifiedPayload.profile,
  };
}

const STORAGE_DEVICE_WALLETS_KEY = 'quenvora_device_wallets_v1';

export function readPrivateDeviceWallets(): SavedWalletLoginRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_DEVICE_WALLETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (w): w is SavedWalletLoginRecord =>
          Boolean(w && typeof w.address === 'string' && isValidSupportedAddress(w.address))
      )
      .sort((a, b) => new Date(b.lastLoginAt).getTime() - new Date(a.lastLoginAt).getTime());
  } catch {
    return [];
  }
}

export function recordPrivateDeviceWallet(params: {
  address: string;
  provider: WalletProviderType;
  walletChain?: string;
  authMethod: SavedWalletLoginRecord['authMethod'];
  onChainVerified?: boolean;
  onChainTxSignature?: string;
}): void {
  const cleanAddr = params.address?.trim();
  if (!cleanAddr || !isValidSupportedAddress(cleanAddr)) return;
  try {
    const list = readPrivateDeviceWallets();
    const nowIso = new Date().toISOString();
    const idx = list.findIndex((item) => item.address.toLowerCase() === cleanAddr.toLowerCase());
    if (idx >= 0) {
      const prev = list[idx];
      list[idx] = {
        address: prev.address,
        provider: params.provider,
        walletChain: params.walletChain || prev.walletChain,
        authMethod:
          params.authMethod === 'onchain_tx'
            ? 'onchain_tx'
            : params.authMethod !== 'manual'
            ? prev.authMethod === 'onchain_tx'
              ? 'onchain_tx'
              : params.authMethod
            : prev.authMethod,
        onChainVerified: Boolean(prev.onChainVerified || params.onChainVerified),
        onChainTxSignature: params.onChainTxSignature || prev.onChainTxSignature,
        label: prev.label,
        firstLoginAt: prev.firstLoginAt,
        lastLoginAt: nowIso,
        loginCount: (prev.loginCount || 0) + 1,
      };
    } else {
      list.unshift({
        address: cleanAddr,
        provider: params.provider,
        walletChain: params.walletChain,
        authMethod: params.authMethod,
        onChainVerified: Boolean(params.onChainVerified),
        onChainTxSignature: params.onChainTxSignature,
        firstLoginAt: nowIso,
        lastLoginAt: nowIso,
        loginCount: 1,
      });
    }
    const sorted = list
      .sort((a, b) => new Date(b.lastLoginAt).getTime() - new Date(a.lastLoginAt).getTime())
      .slice(0, 30);
    localStorage.setItem(STORAGE_DEVICE_WALLETS_KEY, JSON.stringify(sorted));
  } catch {
    // Ignore storage errors
  }
}

function mergeDeviceAndSessionWallets(
  serverList: SavedWalletLoginRecord[],
  deviceList: SavedWalletLoginRecord[]
): SavedWalletLoginRecord[] {
  const map = new Map<string, SavedWalletLoginRecord>();
  for (const item of deviceList) {
    map.set(item.address.toLowerCase(), item);
  }
  for (const item of serverList) {
    const k = item.address.toLowerCase();
    const prev = map.get(k);
    map.set(k, prev ? { ...prev, ...item, label: item.label ?? prev.label } : item);
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.lastLoginAt).getTime() - new Date(a.lastLoginAt).getTime()
  );
}

export async function fetchSavedWalletsRegistry(): Promise<SavedWalletLoginRecord[]> {
  const deviceList = readPrivateDeviceWallets();
  const headers = getSessionAuthHeaders();
  if (!headers['X-SolScope-Session']) {
    return deviceList;
  }
  try {
    const res = await fetch('/api/auth/saved-wallets', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...headers },
    });
    const data = await safeParseJsonResponse<{ wallets?: SavedWalletLoginRecord[] }>(
      res,
      'Failed to load saved wallets list'
    );
    const serverWallets = Array.isArray(data.wallets) ? data.wallets : [];
    return mergeDeviceAndSessionWallets(serverWallets, deviceList);
  } catch {
    return deviceList;
  }
}

export async function updateSavedWalletLabel(
  address: string,
  label: string
): Promise<SavedWalletLoginRecord[]> {
  const cleanAddr = address.trim();
  const cleanLabel = label.trim().slice(0, 48) || undefined;
  let nextDevice = readPrivateDeviceWallets().map((w) =>
    w.address.toLowerCase() === cleanAddr.toLowerCase() ? { ...w, label: cleanLabel } : w
  );
  try {
    localStorage.setItem(STORAGE_DEVICE_WALLETS_KEY, JSON.stringify(nextDevice));
  } catch {
    // Ignore storage error
  }
  const headers = getSessionAuthHeaders();
  if (!headers['X-SolScope-Session']) {
    return nextDevice;
  }
  try {
    const res = await fetch(`/api/auth/saved-wallets/${encodeURIComponent(cleanAddr)}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ label }),
    });
    if (res.ok) {
      const data = await safeParseJsonResponse<{ wallets?: SavedWalletLoginRecord[] }>(
        res,
        'Failed to update wallet label'
      );
      if (Array.isArray(data.wallets)) {
        nextDevice = mergeDeviceAndSessionWallets(data.wallets, nextDevice);
      }
    }
  } catch {
    // Keep device-local label update
  }
  return nextDevice;
}

export async function deleteSavedWalletRecord(address: string): Promise<SavedWalletLoginRecord[]> {
  const cleanAddr = address.trim();
  const nextDevice = readPrivateDeviceWallets().filter(
    (w) => w.address.toLowerCase() !== cleanAddr.toLowerCase()
  );
  try {
    localStorage.setItem(STORAGE_DEVICE_WALLETS_KEY, JSON.stringify(nextDevice));
  } catch {
    // Ignore storage error
  }
  const headers = getSessionAuthHeaders();
  if (!headers['X-SolScope-Session']) {
    return nextDevice;
  }
  try {
    const res = await fetch(`/api/auth/saved-wallets/${encodeURIComponent(cleanAddr)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers,
    });
    if (res.ok) {
      const data = await safeParseJsonResponse<{ wallets?: SavedWalletLoginRecord[] }>(
        res,
        'Failed to remove wallet from saved list'
      );
      if (Array.isArray(data.wallets)) {
        return mergeDeviceAndSessionWallets(data.wallets, nextDevice);
      }
    }
  } catch {
    // Keep device-local deletion
  }
  return nextDevice;
}

export const EVM_NETWORK_PARAMS: Record<
  EvmChainKey,
  {
    chainIdHex: string;
    chainName: string;
    nativeCurrency: { name: string; symbol: string; decimals: number };
    rpcUrls: string[];
    blockExplorerUrls: string[];
  }
> = {
  ethereum: {
    chainIdHex: '0x1',
    chainName: 'Ethereum Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://ethereum-rpc.publicnode.com'],
    blockExplorerUrls: ['https://etherscan.io'],
  },
  base: {
    chainIdHex: '0x2105',
    chainName: 'Base Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://base-rpc.publicnode.com'],
    blockExplorerUrls: ['https://basescan.org'],
  },
  bsc: {
    chainIdHex: '0x38',
    chainName: 'BNB Smart Chain',
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    rpcUrls: ['https://bsc-rpc.publicnode.com'],
    blockExplorerUrls: ['https://bscscan.com'],
  },
  arbitrum: {
    chainIdHex: '0xa4b1',
    chainName: 'Arbitrum One',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://arbitrum-one-rpc.publicnode.com'],
    blockExplorerUrls: ['https://arbiscan.io'],
  },
  polygon: {
    chainIdHex: '0x89',
    chainName: 'Polygon PoS',
    nativeCurrency: { name: 'POL', symbol: 'POL', decimals: 18 },
    rpcUrls: ['https://polygon-bor-rpc.publicnode.com'],
    blockExplorerUrls: ['https://polygonscan.com'],
  },
  avalanche: {
    chainIdHex: '0xa86a',
    chainName: 'Avalanche C-Chain',
    nativeCurrency: { name: 'AVAX', symbol: 'AVAX', decimals: 18 },
    rpcUrls: ['https://avalanche-c-chain-rpc.publicnode.com'],
    blockExplorerUrls: ['https://snowscan.xyz'],
  },
  optimism: {
    chainIdHex: '0xa',
    chainName: 'Optimism Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://optimism-rpc.publicnode.com'],
    blockExplorerUrls: ['https://optimistic.etherscan.io'],
  },
  elysium: {
    chainIdHex: '0x53b',
    chainName: 'Elysium Chain',
    nativeCurrency: { name: 'LAVA', symbol: 'LAVA', decimals: 18 },
    rpcUrls: ['https://rpc.elysiumchain.tech', 'https://elysium-rpc.publicnode.com'],
    blockExplorerUrls: ['https://blockscout.l1.elysiumchain.tech'],
  },
  hyperevm: {
    chainIdHex: '0x3e7',
    chainName: 'HyperEVM (Hyperliquid)',
    nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
    rpcUrls: ['https://rpc.hyperliquid.xyz/evm'],
    blockExplorerUrls: ['https://hyperevmscan.io'],
  },
  ink: {
    chainIdHex: '0xdef1',
    chainName: 'Ink Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://rpc-gel.inkonchain.com'],
    blockExplorerUrls: ['https://explorer.inkonchain.com'],
  },
  arc: {
    chainIdHex: '0x1',
    chainName: 'Arc / EVM Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://ethereum-rpc.publicnode.com'],
    blockExplorerUrls: ['https://etherscan.io'],
  },
};

function mapHexChainIdToKey(hexChain?: string): EvmChainKey {
  const norm = (hexChain || '').toLowerCase();
  if (norm === '0x2105' || norm === '8453') return 'base';
  if (norm === '0x38' || norm === '56') return 'bsc';
  if (norm === '0xa4b1' || norm === '42161') return 'arbitrum';
  if (norm === '0x89' || norm === '137') return 'polygon';
  if (norm === '0xa86a' || norm === '43114') return 'avalanche';
  if (norm === '0xa' || norm === '10') return 'optimism';
  if (norm === '0x53b' || norm === '1339' || norm === '0x1863d' || norm === '99901') return 'elysium';
  if (norm === '0x3e7' || norm === '999') return 'hyperevm';
  if (norm === '0xdef1' || norm === '57073') return 'ink';
  return 'ethereum';
}

export function getEvmProviderDisplayName(type: EvmWalletType): string {
  if (type === 'metamask') return 'MetaMask';
  if (type === 'rabby') return 'Rabby Wallet';
  if (type === 'okx') return 'OKX Wallet';
  if (type === 'coinbase') return 'Coinbase Wallet';
  if (type === 'phantom') return 'Phantom EVM';
  if (type === 'bitget') return 'Bitget Wallet EVM';
  if (type === 'trust') return 'Trust Wallet EVM';
  return 'Browser Web3 Wallet (EVM)';
}

function utf8ToHex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let hex = '0x';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export class EvmWalletPartialConnectError extends Error {
  connectedAddress?: string;
  providerType: WalletProviderType;
  walletChain: EvmChainKey;
  constructor(
    message: string,
    providerType: EvmWalletType | WalletProviderType,
    walletChain: EvmChainKey,
    connectedAddress?: string
  ) {
    super(message);
    this.name = 'EvmWalletPartialConnectError';
    this.providerType = normalizeWalletProviderForSession(providerType, true);
    this.walletChain = walletChain;
    this.connectedAddress = connectedAddress;
  }
}

export interface QuenvoraEip712TypedDataPayload {
  domain: {
    chainId: number;
    name: 'QuenvoraSignLogin';
    verifyingContract: '0x0000000000000000000000000000000000000000';
    version: '1';
  };
  message: {
    quenvoraChain: string;
    signatureChainId: string;
    walletAddress: string;
    appName: 'Quenvora';
    domainHost: string;
    sessionScope: 'Private Read-Only Auth (No Gas / No Transfer)';
    nonce: number;
    type: 'authorizeLogin';
  };
  primaryType: 'AuthorizeLogin';
  types: {
    EIP712Domain: Array<{ name: string; type: string }>;
    AuthorizeLogin: Array<{ name: string; type: string }>;
  };
}

export function deriveEip712UintNonce(hexNonce: string): number {
  const cleaned = hexNonce.replace(/[^0-9a-fA-F]/g, '').slice(0, 12);
  if (cleaned.length >= 6) {
    const parsed = Number.parseInt(cleaned, 16);
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return Date.now();
}

export function buildQuenvoraEip712LoginPayload(params: {
  address: string;
  chainIdHex?: string;
  chainName?: string;
  nonceHex: string;
}): QuenvoraEip712TypedDataPayload {
  const rawHex = params.chainIdHex && /^0x[0-9a-fA-F]+$/.test(params.chainIdHex)
    ? params.chainIdHex.toLowerCase()
    : '0x1';
  let chainIdNum = Number.parseInt(rawHex, 16);
  if (!Number.isSafeInteger(chainIdNum) || chainIdNum <= 0) {
    chainIdNum = 1;
  }
  const normalizedHex = `0x${chainIdNum.toString(16)}`;
  const numericNonce = deriveEip712UintNonce(params.nonceHex);
  const resolvedHost =
    typeof window !== 'undefined' && window.location?.host
      ? window.location.host
      : 'quenvora.app';

  return {
    domain: {
      chainId: chainIdNum,
      name: 'QuenvoraSignLogin',
      verifyingContract: '0x0000000000000000000000000000000000000000',
      version: '1',
    },
    message: {
      quenvoraChain: chainIdNum === 1 ? 'Mainnet' : params.chainName || 'Mainnet',
      signatureChainId: normalizedHex,
      walletAddress: params.address,
      appName: 'Quenvora',
      domainHost: resolvedHost,
      sessionScope: 'Private Read-Only Auth (No Gas / No Transfer)',
      nonce: numericNonce,
      type: 'authorizeLogin',
    },
    primaryType: 'AuthorizeLogin',
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      AuthorizeLogin: [
        { name: 'quenvoraChain', type: 'string' },
        { name: 'signatureChainId', type: 'string' },
        { name: 'walletAddress', type: 'address' },
        { name: 'appName', type: 'string' },
        { name: 'domainHost', type: 'string' },
        { name: 'sessionScope', type: 'string' },
        { name: 'nonce', type: 'uint256' },
        { name: 'type', type: 'string' },
      ],
    },
  };
}

export async function connectAndAuthenticateEvmWallet(
  providerType: EvmWalletType,
  options?: {
    targetChain?: EvmChainKey;
    preLoginWhales?: unknown[];
    authStandard?: 'caip122' | 'eip712';
    eip6963Detail?: DiscoveredEip6963Wallet;
    onStep?: (stepText: string) => void;
  }
): Promise<{
  address: string;
  provider: WalletProviderType;
  walletChain: EvmChainKey;
  signature: string;
  authMethod: 'evm_typed_data_v4' | 'evm_personal_sign';
  siwxVerified?: boolean;
  siwxStandard?: 'CAIP-122';
  verified: boolean;
  verifiedAt: string;
  sessionToken?: string;
  profile?: WalletProfileState;
}> {
  const effectiveProviderType: EvmWalletType = options?.eip6963Detail
    ? (options.eip6963Detail.kind as EvmWalletType)
    : providerType;
  const label = options?.eip6963Detail?.info.name || getEvmProviderDisplayName(effectiveProviderType);
  let ethProv: Eip1193Provider | null = options?.eip6963Detail
    ? (options.eip6963Detail.provider as Eip1193Provider)
    : getEvmProvider(effectiveProviderType) ?? getEvmProvider('evm');

  if (!ethProv) {
    refreshWalletDiscovery();
    await new Promise((r) => window.setTimeout(r, 120));
    ethProv = getEvmProvider(effectiveProviderType) ?? getEvmProvider('evm');
  }
  if (!ethProv) {
    throw new Error(
      `EVM wallet extension (${label}) was not detected via EIP-6963 or browser providers. Install MetaMask, Rabby, Phantom, Bitget, OKX, or Coinbase Wallet, then click Refresh & Re-Detect.`
    );
  }

  const useCaip122 = options?.authStandard !== 'eip712';

  // Pre-warm nonce concurrently while user approves wallet popup
  const nonceWarmPromise = !cachedAuthNonce ? prefetchAuthNonce() : Promise.resolve(cachedAuthNonce);

  options?.onStep?.(
    useCaip122
      ? `Connecting ${label} via EIP-6963 (CAIP-122 SIWx)...`
      : `Connecting ${label} (EIP-712 QuenvoraSignLogin)...`
  );
  let accounts: string[] = [];
  try {
    accounts = (await withTimeout(
      ethProv.request({ method: 'eth_requestAccounts' }),
      25_000,
      `Connection to ${label} timed out. Open the ${label} extension popup to approve the connection.`
    )) as string[];
  } catch (err) {
    if (isUserRejectedError(err)) {
      throw new Error(`EVM connection request was cancelled in ${label}.`);
    }
    throw new Error(
      err instanceof Error ? `Failed to connect ${label}: ${err.message}` : `Failed to connect ${label}.`
    );
  }

  const address = Array.isArray(accounts) ? accounts[0]?.trim() || '' : '';
  if (!isValidEvmAddress(address)) {
    throw new Error(`EVM address (0x...) is invalid or not active in ${label}.`);
  }

  let activeHex = '';
  try {
    activeHex = String(
      (await withTimeout(
        ethProv.request({ method: 'eth_chainId' }),
        2_500,
        'Timeout chainId'
      )) || ''
    ).toLowerCase();
  } catch {
    activeHex = '';
  }

  const resolvedChain: EvmChainKey = options?.targetChain || mapHexChainIdToKey(activeHex);
  if (options?.targetChain && options.targetChain !== 'arc') {
    const netCfg = EVM_NETWORK_PARAMS[options.targetChain];
    if (netCfg && activeHex && activeHex !== netCfg.chainIdHex.toLowerCase()) {
      options?.onStep?.(`Aligning network to ${netCfg.chainName}...`);
      try {
        await withTimeout(
          ethProv.request({
            method: 'wallet_switchEthereumChain',
            params: [{ chainId: netCfg.chainIdHex }],
          }),
          4_500,
          'Timeout switch network'
        );
      } catch (switchErr) {
        const code = (switchErr as { code?: number })?.code;
        if (code === 4902) {
          try {
            await withTimeout(
              ethProv.request({
                method: 'wallet_addEthereumChain',
                params: [netCfg],
              }),
              4_500,
              'Timeout add network'
            );
          } catch {
            // Keep wallet's active chain so signing always opens immediately
          }
        }
      }
      try {
        const refreshedHex = String(
          (await withTimeout(ethProv.request({ method: 'eth_chainId' }), 2_000, 'Timeout chainId')) || ''
        ).toLowerCase();
        if (/^0x[0-9a-f]+$/.test(refreshedHex)) {
          activeHex = refreshedHex;
        }
      } catch {
        // Ignore refresh error
      }
    }
  }

  const signingChainIdHex =
    /^0x[0-9a-f]+$/i.test(activeHex) && activeHex !== '0x0'
      ? activeHex
      : EVM_NETWORK_PARAMS[resolvedChain]?.chainIdHex || '0x1';
  const numericChainId = Number.parseInt(signingChainIdHex, 16) || 1;

  // Consume pre-warmed nonce (0ms wait) or fall back to server challenge
  let usedNonceEntry = takeValidCachedNonce();
  if (!usedNonceEntry) {
    const awaited = await nonceWarmPromise;
    if (awaited?.nonce) {
      usedNonceEntry = takeValidCachedNonce() ?? {
        nonce: awaited.nonce,
        nonceToken: awaited.nonceToken,
      };
    }
  }

  let challengeNonce = '';
  let nonceToken: string | undefined;
  let siwxMessage = '';

  if (usedNonceEntry) {
    challengeNonce = usedNonceEntry.nonce;
    nonceToken = usedNonceEntry.nonceToken;
    const builtSiwx = buatPesanSIWx({
      chainName: EVM_NETWORK_PARAMS[resolvedChain]?.chainName || 'Ethereum / EVM',
      address,
      chainId: numericChainId,
      nonce: challengeNonce,
    });
    siwxMessage = builtSiwx.message;
    void prefetchAuthNonce();
  } else {
    options?.onStep?.(`Creating CAIP-122 SIWx challenge (${resolvedChain.toUpperCase()})...`);
    const challengeRes = await fetch('/api/auth/challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address,
        provider: label,
        chainId: String(numericChainId),
        standard: 'caip122',
      }),
    });
    const challengeData = await safeParseJsonResponse<{ nonce: string; nonceToken?: string; message: string }>(
      challengeRes,
      'Failed to create EVM authentication challenge'
    );
    challengeNonce = challengeData.nonce;
    nonceToken = challengeData.nonceToken;
    siwxMessage = challengeData.message;
  }

  const typedData = buildQuenvoraEip712LoginPayload({
    address,
    chainIdHex: signingChainIdHex,
    chainName: EVM_NETWORK_PARAMS[resolvedChain]?.chainName || resolvedChain.toUpperCase(),
    nonceHex: challengeNonce,
  });

  let signature = '';
  let usedAuthMethod: 'evm_typed_data_v4' | 'evm_personal_sign' = useCaip122
    ? 'evm_personal_sign'
    : 'evm_typed_data_v4';

  const signPersonalSiwx = async (msg: string): Promise<string> => {
    options?.onStep?.(
      `Approve the CAIP-122 SIWx signature in ${label} (Read-Only · Free · Valid 5 Min)...`
    );
    try {
      const sigRes = await withTimeout(
        ethProv!.request({
          method: 'personal_sign',
          params: [utf8ToHex(msg), address],
        }),
        30_000,
        `CAIP-122 SIWx signature in ${label} timed out.`
      );
      return typeof sigRes === 'string' ? sigRes.trim() : '';
    } catch (signErr) {
      if (isUserRejectedError(signErr)) {
        throw signErr;
      }
      const fallbackSig = await withTimeout(
        ethProv!.request({
          method: 'personal_sign',
          params: [msg, address],
        }),
        30_000,
        `CAIP-122 SIWx signature in ${label} timed out.`
      );
      return typeof fallbackSig === 'string' ? fallbackSig.trim() : '';
    }
  };

  if (useCaip122) {
    try {
      signature = await signPersonalSiwx(siwxMessage);
    } catch (siwxErr) {
      if (isUserRejectedError(siwxErr)) {
        throw new EvmWalletPartialConnectError(
          `CAIP-122 SIWx signature was cancelled in ${label}. You can still enter watch-only mode using ${shortenAddress(address, 5)}.`,
          effectiveProviderType,
          resolvedChain,
          address
        );
      }
      throw new EvmWalletPartialConnectError(
        `${label} wallet connected (${shortenAddress(address, 5)}), but CAIP-122 signing failed: ${
          siwxErr instanceof Error ? siwxErr.message : 'Signing failed'
        }`,
        effectiveProviderType,
        resolvedChain,
        address
      );
    }
  } else {
    options?.onStep?.(`Approve QuenvoraSignLogin (EIP-712) in ${label} — free, gasless...`);
    try {
      const typedSigRes = await withTimeout(
        ethProv.request({
          method: 'eth_signTypedData_v4',
          params: [address, JSON.stringify(typedData)],
        }),
        30_000,
        `QuenvoraSignLogin signature in ${label} timed out.`
      );
      signature = typeof typedSigRes === 'string' ? typedSigRes.trim() : '';
    } catch (typedErr) {
      if (isUserRejectedError(typedErr)) {
        throw new EvmWalletPartialConnectError(
          `Login signature was cancelled in ${label}. You can still enter watch-only mode using ${shortenAddress(address, 5)}.`,
          effectiveProviderType,
          resolvedChain,
          address
        );
      }
      usedAuthMethod = 'evm_personal_sign';
      try {
        signature = await signPersonalSiwx(siwxMessage);
      } catch (innerErr) {
        if (isUserRejectedError(innerErr)) {
          throw new EvmWalletPartialConnectError(
            `EVM signature was cancelled in ${label}. You can still enter watch-only mode using ${shortenAddress(address, 5)}.`,
            effectiveProviderType,
            resolvedChain,
            address
          );
        }
        throw new EvmWalletPartialConnectError(
          `${label} wallet connected (${shortenAddress(address, 5)}), but login signing failed: ${
            innerErr instanceof Error ? innerErr.message : 'Signing failed'
          }`,
          effectiveProviderType,
          resolvedChain,
          address
        );
      }
    }
  }

  if (!/^0x[0-9a-fA-F]{130,}$/.test(signature)) {
    throw new EvmWalletPartialConnectError(
      `${label} wallet connected (${shortenAddress(address, 5)}), but the extension did not return a valid cryptographic signature.`,
      effectiveProviderType,
      resolvedChain,
      address
    );
  }

  options?.onStep?.(
    usedAuthMethod === 'evm_personal_sign'
      ? 'Verifying CAIP-122 SIWx message & isolating private session...'
      : 'Verifying EIP-712 signature & isolating private session...'
  );
  let verifyRes = await fetch('/api/auth/verify', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      address,
      signature,
      provider: normalizeWalletProviderForSession(effectiveProviderType, true),
      walletChain: resolvedChain,
      authMethod: usedAuthMethod,
      typedData: usedAuthMethod === 'evm_typed_data_v4' ? typedData : undefined,
      message: usedAuthMethod === 'evm_personal_sign' ? siwxMessage : undefined,
      nonce: challengeNonce,
      nonceToken,
      preLoginWhales: options?.preLoginWhales,
    }),
  });

  if (verifyRes.status === 401 && usedNonceEntry) {
    cachedAuthNonce = null;
    try {
      options?.onStep?.(`Refreshing CAIP-122 challenge in ${label}...`);
      const freshChRes = await fetch('/api/auth/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          address,
          provider: label,
          chainId: String(numericChainId),
          standard: 'caip122',
        }),
      });
      const freshCh = await safeParseJsonResponse<{ nonce: string; nonceToken?: string; message: string }>(
        freshChRes,
        'Failed to refresh EVM authentication challenge'
      );
      const freshTyped = buildQuenvoraEip712LoginPayload({
        address,
        chainIdHex: signingChainIdHex,
        chainName: EVM_NETWORK_PARAMS[resolvedChain]?.chainName || resolvedChain.toUpperCase(),
        nonceHex: freshCh.nonce,
      });
      let freshSig = '';
      let freshMethod: 'evm_typed_data_v4' | 'evm_personal_sign' = usedAuthMethod;
      if (freshMethod === 'evm_typed_data_v4') {
        try {
          const tdRes = await withTimeout(
            ethProv.request({
              method: 'eth_signTypedData_v4',
              params: [address, JSON.stringify(freshTyped)],
            }),
            30_000,
            `QuenvoraSignLogin signature in ${label} timed out.`
          );
          freshSig = typeof tdRes === 'string' ? tdRes.trim() : '';
        } catch (retryTdErr) {
          if (isUserRejectedError(retryTdErr)) {
            throw new EvmWalletPartialConnectError(
              `Login signature was cancelled in ${label}.`,
              effectiveProviderType,
              resolvedChain,
              address
            );
          }
          freshMethod = 'evm_personal_sign';
          freshSig = await signPersonalSiwx(freshCh.message);
        }
      } else {
        try {
          freshSig = await signPersonalSiwx(freshCh.message);
        } catch (retrySiwxErr) {
          if (isUserRejectedError(retrySiwxErr)) {
            throw new EvmWalletPartialConnectError(
              `CAIP-122 SIWx signature was cancelled in ${label}.`,
              effectiveProviderType,
              resolvedChain,
              address
            );
          }
        }
      }
      if (/^0x[0-9a-fA-F]{130,}$/.test(freshSig)) {
        signature = freshSig;
        usedAuthMethod = freshMethod;
        verifyRes = await fetch('/api/auth/verify', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            address,
            signature,
            provider: normalizeWalletProviderForSession(effectiveProviderType, true),
            walletChain: resolvedChain,
            authMethod: usedAuthMethod,
            typedData: usedAuthMethod === 'evm_typed_data_v4' ? freshTyped : undefined,
            message: usedAuthMethod === 'evm_personal_sign' ? freshCh.message : undefined,
            nonce: freshCh.nonce,
            nonceToken: freshCh.nonceToken,
            preLoginWhales: options?.preLoginWhales,
          }),
        });
      }
    } catch (err) {
      if (err instanceof EvmWalletPartialConnectError) throw err;
    }
  }

  let verifiedPayload: {
    verified: boolean;
    siwxVerified?: boolean;
    siwxStandard?: 'CAIP-122';
    address: string;
    walletChain?: string;
    authMethod?: 'evm_typed_data_v4' | 'evm_personal_sign';
    verifiedAt: string;
    sessionToken?: string;
    profile?: WalletProfileState;
  };
  try {
    verifiedPayload = await safeParseJsonResponse<{
      verified: boolean;
      siwxVerified?: boolean;
      siwxStandard?: 'CAIP-122';
      address: string;
      walletChain?: string;
      authMethod?: 'evm_typed_data_v4' | 'evm_personal_sign';
      verifiedAt: string;
      sessionToken?: string;
      profile?: WalletProfileState;
    }>(verifyRes, 'EVM wallet signature verification failed');
  } catch (verifyErr) {
    throw new EvmWalletPartialConnectError(
      verifyErr instanceof Error ? verifyErr.message : 'EVM wallet signature verification failed.',
      effectiveProviderType,
      resolvedChain,
      address
    );
  }

  if (verifiedPayload.sessionToken) {
    setInMemorySessionToken(verifiedPayload.sessionToken);
  }

  return {
    address: verifiedPayload.address || address,
    provider: normalizeWalletProviderForSession(effectiveProviderType, true),
    walletChain: (verifiedPayload.walletChain as EvmChainKey) || resolvedChain,
    signature,
    authMethod: verifiedPayload.authMethod || usedAuthMethod,
    siwxVerified: verifiedPayload.siwxVerified,
    siwxStandard: verifiedPayload.siwxStandard,
    verified: verifiedPayload.verified,
    verifiedAt: verifiedPayload.verifiedAt,
    sessionToken: verifiedPayload.sessionToken,
    profile: verifiedPayload.profile,
  };
}

export async function connectAndAuthenticateEip6963Wallet(
  wallet: DiscoveredEip6963Wallet,
  options?: {
    targetChain?: EvmChainKey;
    preLoginWhales?: unknown[];
    authStandard?: 'caip122' | 'eip712';
    onStep?: (stepText: string) => void;
  }
) {
  return connectAndAuthenticateEvmWallet(wallet.kind as EvmWalletType, {
    ...options,
    eip6963Detail: wallet,
  });
}

export async function disconnectWalletProvider(providerType: WalletProviderType): Promise<void> {
  if (
    providerType === 'manual' ||
    providerType === 'metamask' ||
    providerType === 'rabby' ||
    providerType === 'okx' ||
    providerType === 'coinbase' ||
    providerType === 'trust' ||
    providerType === 'evm'
  ) {
    return;
  }
  const provider = getWalletProvider(providerType);
  if (provider && typeof provider.disconnect === 'function') {
    try {
      await provider.disconnect();
    } catch {
      // Ignore disconnect errors when clearing local session
    }
  }
  const standardWallet = getWalletStandardProvider(providerType);
  const stdDisconnect = standardWallet?.features?.['standard:disconnect']?.disconnect;
  if (stdDisconnect) {
    try {
      await stdDisconnect();
    } catch {
      // Ignore standard disconnect errors
    }
  }
}

export function formatPrice(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return '$0.00';
  if (price >= 1000) {
    return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (price >= 1) {
    return `$${price.toFixed(3)}`;
  }
  if (price >= 0.01) {
    return `$${price.toFixed(4)}`;
  }
  if (price >= 0.0001) {
    return `$${price.toFixed(6)}`;
  }
  return `$${price.toFixed(8)}`;
}

export function formatCompactUsd(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '$0';
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

export function formatSignedPct(val: number): string {
  if (!Number.isFinite(val)) return '0.00%';
  const prefix = val > 0 ? '+' : '';
  return `${prefix}${val.toFixed(2)}%`;
}

export const STORAGE_SESSION_TOKEN_KEY = 'solscope_session_token_v1';
export const STORAGE_PRICE_ALERTS_KEY = 'solscope_price_alerts_v1';
export const STORAGE_FOLLOWED_WHALES_KEY = 'solscope_followed_whales_v1';

// Keep verified bearer tokens strictly in JS memory (never long-lived in localStorage);
// HttpOnly Secure SameSite=None Partitioned cookies handle reload persistence.
let inMemorySessionToken: string | null = null;

export function setInMemorySessionToken(token: string | null | undefined): void {
  const clean = typeof token === 'string' ? token.trim() : '';
  inMemorySessionToken = clean || null;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_SESSION_TOKEN_KEY);
    }
  } catch {
    // Ignore storage error
  }
}

export function getInMemorySessionToken(): string | null {
  return inMemorySessionToken;
}

export function getSessionAuthHeaders(tokenOverride?: string | null): Record<string, string> {
  const token =
    typeof tokenOverride === 'string' && tokenOverride.trim()
      ? tokenOverride.trim()
      : inMemorySessionToken ?? '';
  return token ? { 'X-SolScope-Session': token } : {};
}

// ============================================================================
// Mobile-First Wallet Login & Direct Pump.fun / Jupiter App Switcher Helpers
// ============================================================================

export type MobileWalletId =
  | 'okx'
  | 'phantom'
  | 'solflare'
  | 'metamask'
  | 'bitget'
  | 'trust'
  | 'coinbase';

export const STORAGE_PREFERRED_MOBILE_WALLET_KEY = 'quenvora_preferred_mobile_wallet_v1';
export const STORAGE_MOBILE_TRADE_PREF_KEY = 'quenvora_mobile_trade_pref_v1';

export function readPreferredMobileWallet(): MobileWalletId | null {
  try {
    const raw = localStorage.getItem(STORAGE_PREFERRED_MOBILE_WALLET_KEY)?.trim().toLowerCase();
    if (
      raw === 'okx' ||
      raw === 'phantom' ||
      raw === 'solflare' ||
      raw === 'metamask' ||
      raw === 'bitget' ||
      raw === 'trust' ||
      raw === 'coinbase'
    ) {
      return raw;
    }
  } catch {
    // Ignore storage failures
  }
  return null;
}

export function buildMobileAppDeepLinkForWallet(
  walletId: MobileWalletId,
  targetUrl: string,
  family: 'solana' | 'evm' = 'solana'
): {
  primaryHref: string;
  fallbackHref: string;
  isCustomScheme: boolean;
} {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return { primaryHref: targetUrl, fallbackHref: targetUrl, isCustomScheme: false };
  }

  const cleanHref = parsed.toString();
  const encUrl = encodeURIComponent(cleanHref);
  const encOrigin = encodeURIComponent(parsed.origin);
  const strippedProto = cleanHref.replace(/^https?:\/\//i, '');
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isAndroid = /android/i.test(ua);

  switch (walletId) {
    case 'phantom': {
      const href = `https://phantom.app/ul/browse/${encUrl}?ref=${encOrigin}`;
      return { primaryHref: href, fallbackHref: href, isCustomScheme: false };
    }
    case 'solflare': {
      const href = `https://solflare.com/ul/v1/browse/${encUrl}?ref=${encOrigin}`;
      return { primaryHref: href, fallbackHref: href, isCustomScheme: false };
    }
    case 'metamask': {
      const href = `https://link.metamask.io/dapp/${strippedProto}`;
      return { primaryHref: href, fallbackHref: href, isCustomScheme: false };
    }
    case 'bitget': {
      const href = `https://bkcode.vip?action=url&url=${encUrl}`;
      return { primaryHref: href, fallbackHref: href, isCustomScheme: false };
    }
    case 'coinbase': {
      const href = `https://go.cb-w.com/dapp?cb_url=${encUrl}`;
      return { primaryHref: href, fallbackHref: href, isCustomScheme: false };
    }
    case 'trust': {
      const coinId = family === 'solana' ? '501' : '60';
      const href = `https://link.trustwallet.com/open_url?coin_id=${coinId}&url=${encUrl}`;
      return { primaryHref: href, fallbackHref: href, isCustomScheme: false };
    }
    case 'okx': {
      const okxScheme = `okx://wallet/dapp/url?dappUrl=${encUrl}`;
      const fallbackHref = `https://www.okx.com/download?appendQuery=true&deeplink=${encodeURIComponent(okxScheme)}`;
      if (isAndroid) {
        const androidIntent = `intent://wallet/dapp/url?dappUrl=${encUrl}#Intent;scheme=okx;package=com.okinc.okex.gp;S.browser_fallback_url=${encodeURIComponent(fallbackHref)};end`;
        return {
          primaryHref: androidIntent,
          fallbackHref,
          isCustomScheme: false,
        };
      }
      return {
        primaryHref: okxScheme,
        fallbackHref,
        isCustomScheme: true,
      };
    }
  }
}

export function launchMobileExternalApp(primaryHref: string, fallbackHref?: string): void {
  if (typeof window === 'undefined' || !primaryHref) return;
  const isHttpsOrIntent =
    primaryHref.startsWith('https://') ||
    primaryHref.startsWith('http://') ||
    primaryHref.startsWith('intent://');

  const safeNavigate = (url: string) => {
    try {
      window.location.href = url;
    } catch {
      if (fallbackHref && fallbackHref !== url) {
        try {
          window.location.href = fallbackHref;
        } catch {
          window.open(fallbackHref, '_blank', 'noopener,noreferrer');
        }
      }
    }
  };

  if (isHttpsOrIntent || !fallbackHref || fallbackHref === primaryHref) {
    safeNavigate(primaryHref);
    return;
  }

  let leftPage = false;
  const onLeave = () => {
    if (document.visibilityState === 'hidden') leftPage = true;
  };
  const onPageHide = () => {
    leftPage = true;
  };
  document.addEventListener('visibilitychange', onLeave);
  window.addEventListener('pagehide', onPageHide);

  window.setTimeout(() => {
    document.removeEventListener('visibilitychange', onLeave);
    window.removeEventListener('pagehide', onPageHide);
    if (!leftPage && document.visibilityState === 'visible') {
      safeNavigate(fallbackHref);
    }
  }, 1350);

  safeNavigate(primaryHref);
}

export type MobileTradePlatform = 'jupiter' | 'pumpfun';

export interface MobileTradeAppTarget {
  platform: MobileTradePlatform;
  url: string;
  mint?: string;
}

export type MobileTradeRouteOptionId =
  | 'native_app'
  | 'in_wallet_current'
  | 'wallet_phantom'
  | 'wallet_okx'
  | 'wallet_solflare'
  | 'wallet_bitget'
  | 'wallet_trust'
  | 'wallet_metamask'
  | 'mobile_browser';

export interface MobileTradeDestinationOption {
  id: MobileTradeRouteOptionId;
  title: string;
  subtitle: string;
  badge?: string;
  recommended?: boolean;
  href: string;
  fallbackHref: string;
  isCurrentWebview?: boolean;
  walletId?: MobileWalletId;
}

export interface MobileTradePreferences {
  jupiterDefault?: MobileTradeRouteOptionId;
  pumpfunDefault?: MobileTradeRouteOptionId;
}

export function readMobileTradePreferences(): MobileTradePreferences {
  try {
    const raw = localStorage.getItem(STORAGE_MOBILE_TRADE_PREF_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as MobileTradePreferences;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeMobileTradePreferences(next: MobileTradePreferences): void {
  try {
    localStorage.setItem(STORAGE_MOBILE_TRADE_PREF_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage failures
  }
}

export function clearMobileTradePreferences(): void {
  try {
    localStorage.removeItem(STORAGE_MOBILE_TRADE_PREF_KEY);
  } catch {
    // Ignore storage failures
  }
}

export function parseTradeAppTargetFromUrl(rawHref: string): MobileTradeAppTarget | null {
  if (!rawHref) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawHref, typeof window !== 'undefined' ? window.location.origin : 'https://quenvora.app');
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'jup.ag' || host.endsWith('.jup.ag')) {
    const outMint =
      parsed.searchParams.get('outputMint') ||
      parsed.searchParams.get('buy') ||
      undefined;
    const inMint =
      parsed.searchParams.get('inputMint') ||
      parsed.searchParams.get('sell') ||
      undefined;
    let pathMint: string | undefined;
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts[0] === 'swap' && parts[1] && parts[1].includes('-')) {
      const [pIn, pOut] = parts[1].split('-');
      pathMint =
        pOut && pOut !== 'SOL' && pOut !== SOL_NATIVE_MINT
          ? pOut
          : pIn && pIn !== 'SOL' && pIn !== SOL_NATIVE_MINT
          ? pIn
          : pOut || pIn;
    }
    const mint =
      outMint && outMint !== SOL_NATIVE_MINT
        ? outMint
        : inMint && inMint !== SOL_NATIVE_MINT
        ? inMint
        : pathMint || outMint || inMint;
    return {
      platform: 'jupiter',
      url: parsed.toString(),
      mint: mint && mint.trim().length >= 20 ? mint.trim() : undefined,
    };
  }
  if (host === 'pump.fun' || host.endsWith('.pump.fun')) {
    const parts = parsed.pathname.split('/').filter(Boolean);
    const coinIdx = parts.indexOf('coin');
    const mint = coinIdx >= 0 && parts[coinIdx + 1] ? parts[coinIdx + 1] : parts[parts.length - 1];
    let safeMint: string | undefined;
    if (mint) {
      try {
        const decoded = decodeURIComponent(mint.trim());
        safeMint = decoded.length >= 20 ? decoded : undefined;
      } catch {
        safeMint = mint.trim().length >= 20 ? mint.trim() : undefined;
      }
    }
    return {
      platform: 'pumpfun',
      url: parsed.toString(),
      mint: safeMint,
    };
  }
  return null;
}

export function buildNativeMobileTradeAppLaunch(
  target: MobileTradeAppTarget,
  env?: WalletEnvironmentDiagnostics
): {
  primaryHref: string;
  fallbackHref: string;
  appLabel: string;
  isCurrentWebview: boolean;
} {
  const liveEnv = env ?? getWalletEnvironmentDiagnostics();
  const isJupiter = target.platform === 'jupiter';
  const appLabel = isJupiter ? 'Jupiter App' : 'Pump.fun App';

  let parsed: URL;
  try {
    parsed = new URL(target.url);
  } catch {
    const fallbackUrl = isJupiter
      ? target.mint
        ? buildJupiterSwapUrl({ action: 'buy', mint: target.mint })
        : 'https://jup.ag/swap'
      : target.mint
      ? buildPumpFunTradeUrl(target.mint)
      : 'https://pump.fun/board';
    parsed = new URL(fallbackUrl);
  }

  // Ensure canonical host and exact coin mint parameters
  if (isJupiter) {
    if (!parsed.hostname.endsWith('jup.ag')) {
      parsed = new URL(
        target.mint
          ? buildJupiterSwapUrl({ action: 'buy', mint: target.mint })
          : 'https://jup.ag/swap'
      );
    }
    if (
      target.mint &&
      !parsed.searchParams.get('outputMint') &&
      !parsed.searchParams.get('buy')
    ) {
      parsed.searchParams.set('sell', SOL_NATIVE_MINT);
      parsed.searchParams.set('buy', target.mint);
      parsed.searchParams.set('inputMint', SOL_NATIVE_MINT);
      parsed.searchParams.set('outputMint', target.mint);
    }
  } else {
    if (!parsed.hostname.endsWith('pump.fun')) {
      parsed = new URL(
        target.mint ? buildPumpFunTradeUrl(target.mint) : 'https://pump.fun/board'
      );
    } else if (target.mint && !parsed.pathname.includes('/coin/')) {
      const chainParam = parsed.searchParams.get('chain') || undefined;
      parsed = new URL(buildPumpFunTradeUrl(target.mint, chainParam));
    }
  }

  const cleanHttpsUrl = parsed.toString();

  if (liveEnv.isInWalletBrowser) {
    return {
      primaryHref: cleanHttpsUrl,
      fallbackHref: cleanHttpsUrl,
      appLabel: liveEnv.inAppWalletLabel || appLabel,
      isCurrentWebview: true,
    };
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isAndroid = /android/i.test(ua);

  if (isAndroid) {
    const pkg = isJupiter ? 'ag.jup.jupiter.android' : 'com.batonresearch.pump';
    const hostPath = `${parsed.host}${parsed.pathname}${parsed.search}`;
    const intentUrl = `intent://${hostPath}#Intent;scheme=https;package=${pkg};S.browser_fallback_url=${encodeURIComponent(cleanHttpsUrl)};end`;
    return {
      primaryHref: intentUrl,
      fallbackHref: cleanHttpsUrl,
      appLabel,
      isCurrentWebview: false,
    };
  }

  return {
    primaryHref: cleanHttpsUrl,
    fallbackHref: cleanHttpsUrl,
    appLabel,
    isCurrentWebview: false,
  };
}

export function launchDirectMobileTradeApp(
  target: MobileTradeAppTarget,
  env?: WalletEnvironmentDiagnostics
): { appLabel: string; fallbackHref: string } {
  const launch = buildNativeMobileTradeAppLaunch(target, env);
  if (typeof window !== 'undefined') {
    if (launch.isCurrentWebview) {
      window.location.href = launch.primaryHref;
    } else {
      launchMobileExternalApp(launch.primaryHref, launch.fallbackHref);
    }
  }
  return { appLabel: launch.appLabel, fallbackHref: launch.fallbackHref };
}

export function buildMobileTradeDestinations(params: {
  tradeUrl: string;
  platform: MobileTradePlatform;
  activeProvider?: WalletProviderType | null;
  env?: WalletEnvironmentDiagnostics;
}): MobileTradeDestinationOption[] {
  const env = params.env ?? getWalletEnvironmentDiagnostics();
  const preferredWallet = readPreferredMobileWallet();
  const activeId: MobileWalletId | null =
    params.activeProvider &&
    params.activeProvider !== 'manual' &&
    params.activeProvider !== 'evm'
      ? (params.activeProvider as MobileWalletId)
      : env.inAppWalletId && env.inAppWalletId !== 'universal'
      ? (env.inAppWalletId as MobileWalletId)
      : preferredWallet;

  const options: MobileTradeDestinationOption[] = [];

  if (env.isInWalletBrowser) {
    options.push({
      id: 'in_wallet_current',
      title: `Open Directly in ${env.inAppWalletLabel || 'This Wallet Browser'}`,
      subtitle: 'Stay inside this wallet app so your balance stays connected & ready to swap',
      badge: 'Connected',
      recommended: true,
      href: params.tradeUrl,
      fallbackHref: params.tradeUrl,
      isCurrentWebview: true,
    });
  }

  const parsedTarget = parseTradeAppTargetFromUrl(params.tradeUrl);
  const nativeLaunch = buildNativeMobileTradeAppLaunch(
    parsedTarget ?? { platform: params.platform, url: params.tradeUrl },
    env
  );

  options.push({
    id: 'native_app',
    title: params.platform === 'jupiter' ? 'Jupiter Mobile App' : 'Pump.fun App',
    subtitle:
      params.platform === 'jupiter'
        ? 'Open directly in the Jupiter mobile app to this coin mint'
        : 'Open directly in the Pump.fun mobile app to this coin mint',
    badge: !env.isInWalletBrowser ? 'Direct App' : 'Official App',
    recommended: !env.isInWalletBrowser,
    href: nativeLaunch.primaryHref,
    fallbackHref: nativeLaunch.fallbackHref,
  });

  const walletChoices: Array<{
    routeId: MobileTradeRouteOptionId;
    walletId: MobileWalletId;
    label: string;
    subtitle: string;
  }> = [
    {
      routeId: 'wallet_phantom',
      walletId: 'phantom',
      label: 'Open in Phantom App',
      subtitle: 'Launch Phantom Browser directly with your wallet ready to trade',
    },
    {
      routeId: 'wallet_okx',
      walletId: 'okx',
      label: 'Open in OKX Wallet App',
      subtitle: 'Launch OKX Web3 Browser for instant mobile buy/swap',
    },
    {
      routeId: 'wallet_solflare',
      walletId: 'solflare',
      label: 'Open in Solflare App',
      subtitle: 'Launch Solflare Browser with your active Solana wallet',
    },
    {
      routeId: 'wallet_bitget',
      walletId: 'bitget',
      label: 'Open in Bitget Wallet App',
      subtitle: 'Open the swap page directly inside Bitget Wallet mobile',
    },
    {
      routeId: 'wallet_trust',
      walletId: 'trust',
      label: 'Open in Trust Wallet App',
      subtitle: 'Open the swap page directly inside Trust Wallet mobile',
    },
    {
      routeId: 'wallet_metamask',
      walletId: 'metamask',
      label: 'Open in MetaMask App',
      subtitle: 'Open via MetaMask mobile dApp browser',
    },
  ];

  // Prioritize active/preferred wallet first among wallet app choices
  walletChoices.sort((a, b) => {
    if (a.walletId === activeId && b.walletId !== activeId) return -1;
    if (b.walletId === activeId && a.walletId !== activeId) return 1;
    return 0;
  });

  for (const wc of walletChoices) {
    // If already inside this exact wallet browser, no need to bounce out to deep link
    if (env.isInWalletBrowser && env.inAppWalletId === wc.walletId) continue;
    const link = buildMobileAppDeepLinkForWallet(wc.walletId, params.tradeUrl, 'solana');
    const isFav = wc.walletId === activeId;
    options.push({
      id: wc.routeId,
      walletId: wc.walletId,
      title: wc.label,
      subtitle: wc.subtitle,
      badge: isFav ? 'Active Wallet' : undefined,
      href: link.primaryHref,
      fallbackHref: link.fallbackHref,
    });
  }

  if (!env.isInWalletBrowser) {
    options.push({
      id: 'mobile_browser',
      title: 'Open in Standard Mobile Browser',
      subtitle: 'Open a new tab in Chrome / Safari without switching apps',
      href: params.tradeUrl,
      fallbackHref: params.tradeUrl,
    });
  }

  return options;
}

export function executeMobileTradeDestination(option: MobileTradeDestinationOption): void {
  if (typeof window === 'undefined') return;
  if (option.isCurrentWebview) {
    window.location.href = option.href;
    return;
  }
  if (option.id === 'mobile_browser') {
    window.open(option.href, '_blank', 'noopener,noreferrer') || (window.location.href = option.href);
    return;
  }
  launchMobileExternalApp(option.href, option.fallbackHref);
}

