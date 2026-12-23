/**
 * Automatic lightweight website self-healing guard.
 *
 * Silently recovers from common minor runtime issues so users do not get stuck
 * on blank screens or stale/corrupted states:
 * 1. Scans & repairs malformed JSON values stored in localStorage.
 * 2. Recovers once from dynamic-import / chunk load failures after deploys
 *    (strictly guarded against reload loops via sessionStorage timestamp).
 * 3. Shields against benign transient rejections (AbortError, ResizeObserver loop,
 *    browser extension/translate noise).
 * 4. Emits a `qv:self-heal-reconnect` event when network connectivity returns so
 *    live scanners resume immediately without manual refresh.
 */

const CHUNK_RELOAD_KEY = 'qv_self_heal_chunk_reload_at';
const CHUNK_RELOAD_COOLDOWN_MS = 60_000;
const STORAGE_BACKUP_PREFIX = 'qv_corrupt_backup_';
let installed = false;

function isBenignTransientMessage(msg: string): boolean {
  if (!msg) return false;
  return (
    /resizeobserver loop (limit exceeded|completed with undelivered notifications)/i.test(msg) ||
    /the operation was aborted|aborterror|signal is aborted/i.test(msg) ||
    /script error\.?$/i.test(msg.trim())
  );
}

function isChunkLoadFailure(msg: string): boolean {
  if (!msg) return false;
  return (
    /failed to fetch dynamically imported module/i.test(msg) ||
    /loading chunk \d+ failed/i.test(msg) ||
    /chunkloaderror/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /importing a module script failed/i.test(msg)
  );
}

function attemptGuardedChunkReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const now = Date.now();
    const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
    if (Number.isFinite(last) && last > 0 && now - last < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
    const url = new URL(window.location.href);
    url.searchParams.set('qv_r', String(now));
    window.location.replace(url.toString());
    return true;
  } catch {
    return false;
  }
}

export function repairCorruptedLocalStorage(): number {
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  let repairedCount = 0;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k) keys.push(k);
    }
    for (const key of keys) {
      if (key.startsWith(STORAGE_BACKUP_PREFIX)) continue;
      // Only inspect Quenvora / app-managed JSON keys
      if (
        !key.startsWith('quenvora_') &&
        !key.startsWith('qv_') &&
        !key.startsWith('solana_') &&
        !key.startsWith('early_whale_')
      ) {
        continue;
      }
      const raw = window.localStorage.getItem(key);
      if (raw === null) continue;
      const trimmed = raw.trim();
      // Only validate entries that look like JSON objects/arrays
      if (
        (trimmed.startsWith('{') && !trimmed.endsWith('}')) ||
        (trimmed.startsWith('[') && !trimmed.endsWith(']'))
      ) {
        try {
          window.sessionStorage.setItem(`${STORAGE_BACKUP_PREFIX}${key}`, raw.slice(0, 1024));
        } catch {
          // Ignore backup quota issues
        }
        window.localStorage.removeItem(key);
        repairedCount += 1;
        continue;
      }
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          JSON.parse(trimmed);
        } catch {
          try {
            window.sessionStorage.setItem(`${STORAGE_BACKUP_PREFIX}${key}`, raw.slice(0, 1024));
          } catch {
            // Ignore backup quota issues
          }
          window.localStorage.removeItem(key);
          repairedCount += 1;
        }
      }
    }
  } catch {
    // Storage access can be blocked in private contexts — fail silently
  }
  return repairedCount;
}

export function installSelfHealGuard(): () => void {
  if (typeof window === 'undefined' || installed) return () => {};
  installed = true;

  // 1. Clean up any corrupted app JSON state before views read it
  repairCorruptedLocalStorage();

  // 2. Clean stale cache-buster query param if a previous chunk reload succeeded
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('qv_r')) {
      url.searchParams.delete('qv_r');
      window.history.replaceState(null, '', url.toString());
    }
  } catch {
    // Ignore history API errors
  }

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    const msg =
      typeof reason === 'string'
        ? reason
        : reason && typeof reason.message === 'string'
        ? reason.message
        : String(reason ?? '');

    if (isChunkLoadFailure(msg)) {
      event.preventDefault();
      attemptGuardedChunkReload();
      return;
    }

    if (isBenignTransientMessage(msg)) {
      event.preventDefault();
    }
  };

  const onWindowError = (event: ErrorEvent) => {
    const msg = String(event.message || event.error?.message || '');
    if (isChunkLoadFailure(msg)) {
      attemptGuardedChunkReload();
      return;
    }
    if (isBenignTransientMessage(msg)) {
      event.preventDefault();
    }
  };

  const onOnline = () => {
    try {
      window.dispatchEvent(new CustomEvent('qv:self-heal-reconnect'));
    } catch {
      // Ignore event dispatch failure
    }
  };

  window.addEventListener('unhandledrejection', onUnhandledRejection);
  window.addEventListener('error', onWindowError);
  window.addEventListener('online', onOnline);

  return () => {
    window.removeEventListener('unhandledrejection', onUnhandledRejection);
    window.removeEventListener('error', onWindowError);
    window.removeEventListener('online', onOnline);
    installed = false;
  };
}
