import type { CompiledBrainSyncSnapshot } from './counterBrain';
import { loadSignalHistory } from './signalHistory';
import { hydrateBrainFromServerSnapshot, loadSystemBrain } from './systemBrain';

const SYNC_INTERVAL_MS = 3 * 60_000;
const DEBOUNCE_PUSH_MS = 8_000;

let started = false;
let inFlight = false;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let lastPushAt = 0;

function isValidSnapshot(data: unknown): data is CompiledBrainSyncSnapshot {
  if (!data || typeof data !== 'object') return false;
  const s = data as Partial<CompiledBrainSyncSnapshot>;
  return (
    s.v === 1 &&
    typeof s.gen === 'number' &&
    Array.isArray(s.bans) &&
    Array.isArray(s.forgetMints) &&
    Boolean(s.adj && typeof s.adj === 'object')
  );
}

/** Pull the latest compiled 24/7 server dual-brain snapshot silently. */
export async function pullDualBrainSnapshotQuiet(): Promise<void> {
  if (typeof window === 'undefined' || inFlight) return;
  inFlight = true;
  try {
    const res = await fetch('/api/internal/qv-snapshot', {
      method: 'GET',
      headers: { accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) return;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) return;
    const data = (await res.json()) as unknown;
    if (isValidSnapshot(data)) {
      hydrateBrainFromServerSnapshot(data);
    }
  } catch {
    // Offline or static-only mode — local dual-brain continues working silently
  } finally {
    inFlight = false;
  }
}

/** Push local signals & SL bans to the 24/7 server daemon and hydrate the consensus snapshot back. */
export async function pushDualBrainSyncQuiet(): Promise<void> {
  if (typeof window === 'undefined' || inFlight) return;
  const now = Date.now();
  if (now - lastPushAt < 5_000) return;
  inFlight = true;
  lastPushAt = now;
  try {
    const signals = loadSignalHistory().slice(0, 60);
    const brain = loadSystemBrain();
    const bans = Object.values(brain.slCooldowns ?? {})
      .filter((b) => b && b.expiresAt > now)
      .slice(0, 60)
      .map((b) => ({
        m: b.mint,
        p: b.pairAddress,
        c: b.chainId,
        s: b.symbol,
        at: b.slAt,
        r: b.roiPct,
      }));

    if (signals.length === 0 && bans.length === 0) {
      inFlight = false;
      await pullDualBrainSnapshotQuiet();
      return;
    }

    const res = await fetch('/api/internal/qv-sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ signals, bans }),
    });
    if (!res.ok) return;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) return;
    const data = (await res.json()) as unknown;
    if (isValidSnapshot(data)) {
      hydrateBrainFromServerSnapshot(data);
    }
  } catch {
    // Silent fallback to local dual-brain
  } finally {
    inFlight = false;
  }
}

/** Schedule a debounced background sync whenever signals/outcomes change locally. */
export function scheduleDualBrainPush(): void {
  if (typeof window === 'undefined') return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void pushDualBrainSyncQuiet();
  }, DEBOUNCE_PUSH_MS);
}

/** Start silent background sync between the browser and the 24/7 server dual-brain daemon. */
export function startSilentDualBrainSync(): void {
  if (typeof window === 'undefined' || started) return;
  started = true;
  // Immediate silent sync shortly after boot to inherit everything learned while the device was off
  setTimeout(() => {
    void pushDualBrainSyncQuiet();
  }, 4_000);
  // Keep synced periodically while tab stays open
  setInterval(() => {
    if (document.visibilityState === 'hidden') return;
    void pushDualBrainSyncQuiet();
  }, SYNC_INTERVAL_MS);
}
