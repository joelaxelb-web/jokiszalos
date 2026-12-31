import WebSocket from 'ws';

export interface PumpPortalNewToken {
  mint: string;
  name: string;
  symbol: string;
  creator: string;
  bondingCurveKey: string;
  signature?: string;
  initialBuy: number;
  solAmount: number;
  vSolInBondingCurve: number;
  vTokensInBondingCurve: number;
  marketCapSol: number;
  uri?: string;
  pool?: string;
  isMayhemMode?: boolean;
  createdAtMs: number;
  createdAt: string;
}

export interface PumpPortalStatus {
  connected: boolean;
  connecting: boolean;
  endpoint: string;
  totalReceived: number;
  bufferSize: number;
  lastConnectedAt: string | null;
  lastTokenAt: string | null;
  lastError: string | null;
}

const PUMPPORTAL_WS_URL = 'wss://pumpportal.fun/api/data';
const MAX_BUFFER_SIZE = 250;
const BASE_RECONNECT_MS = 2_000;
const MAX_RECONNECT_MS = 30_000;
const PING_INTERVAL_MS = 30_000;

let wsInstance: WebSocket | null = null;
let started = false;
let intentionallyStopped = false;
let connected = false;
let connecting = false;
let reconnectAttempts = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let pingTimer: ReturnType<typeof setInterval> | null = null;
let lastConnectedAt: string | null = null;
let lastTokenAt: string | null = null;
let lastError: string | null = null;
let totalReceived = 0;

const tokenBuffer: PumpPortalNewToken[] = [];
const tokenByMint = new Map<string, PumpPortalNewToken>();

const SOLANA_MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function isValidMint(mint: unknown): mint is string {
  return typeof mint === 'string' && SOLANA_MINT_RE.test(mint.trim());
}

function toFiniteNumber(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function clearTimers(): void {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
}

function scheduleReconnect(): void {
  if (intentionallyStopped || reconnectTimer) return;
  const delay = Math.min(MAX_RECONNECT_MS, BASE_RECONNECT_MS * Math.pow(2, reconnectAttempts));
  reconnectAttempts = Math.min(reconnectAttempts + 1, 8);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectInternal();
  }, delay);
}

function ingestTokenMessage(raw: Record<string, unknown>): void {
  const mintRaw = raw.mint;
  if (!isValidMint(mintRaw)) return;
  const mint = mintRaw.trim();
  const nowMs = Date.now();
  const entry: PumpPortalNewToken = {
    mint,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 80) : mint.slice(0, 6),
    symbol:
      typeof raw.symbol === 'string' && raw.symbol.trim()
        ? raw.symbol.trim().slice(0, 24)
        : mint.slice(0, 6),
    creator: typeof raw.traderPublicKey === 'string' ? raw.traderPublicKey.trim() : '',
    bondingCurveKey: typeof raw.bondingCurveKey === 'string' ? raw.bondingCurveKey.trim() : '',
    signature: typeof raw.signature === 'string' ? raw.signature.trim() : undefined,
    initialBuy: toFiniteNumber(raw.initialBuy),
    solAmount: toFiniteNumber(raw.solAmount),
    vSolInBondingCurve: toFiniteNumber(raw.vSolInBondingCurve),
    vTokensInBondingCurve: toFiniteNumber(raw.vTokensInBondingCurve),
    marketCapSol: toFiniteNumber(raw.marketCapSol),
    uri: typeof raw.uri === 'string' && raw.uri.trim() ? raw.uri.trim() : undefined,
    pool: typeof raw.pool === 'string' && raw.pool.trim() ? raw.pool.trim() : 'pump',
    isMayhemMode: Boolean(raw.is_mayhem_mode),
    createdAtMs: nowMs,
    createdAt: new Date(nowMs).toISOString(),
  };

  totalReceived += 1;
  lastTokenAt = entry.createdAt;

  const existingIdx = tokenBuffer.findIndex((t) => t.mint === mint);
  if (existingIdx !== -1) {
    tokenBuffer.splice(existingIdx, 1);
  }
  tokenBuffer.unshift(entry);
  tokenByMint.set(mint, entry);

  while (tokenBuffer.length > MAX_BUFFER_SIZE) {
    const removed = tokenBuffer.pop();
    if (removed) {
      tokenByMint.delete(removed.mint);
    }
  }
}

function connectInternal(): void {
  if (intentionallyStopped || connecting) return;
  if (wsInstance && (wsInstance.readyState === WebSocket.OPEN || wsInstance.readyState === WebSocket.CONNECTING)) {
    return;
  }

  connecting = true;
  let socket: WebSocket;
  try {
    socket = new WebSocket(PUMPPORTAL_WS_URL, { handshakeTimeout: 10_000 });
  } catch (err) {
    connecting = false;
    lastError = err instanceof Error ? err.message : 'Failed to create PumpPortal WebSocket';
    scheduleReconnect();
    return;
  }

  wsInstance = socket;

  socket.on('open', () => {
    connecting = false;
    connected = true;
    reconnectAttempts = 0;
    lastError = null;
    lastConnectedAt = new Date().toISOString();
    try {
      socket.send(JSON.stringify({ method: 'subscribeNewToken' }));
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Failed to subscribeNewToken';
    }
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) {
        try {
          socket.ping();
        } catch {
          // Ignore ping error; close handler will reconnect
        }
      }
    }, PING_INTERVAL_MS);
  });

  socket.on('message', (data: WebSocket.RawData) => {
    try {
      const text = typeof data === 'string' ? data : data.toString('utf8');
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && parsed.mint) {
        ingestTokenMessage(parsed);
      }
    } catch {
      // Ignore non-JSON or malformed frames
    }
  });

  socket.on('error', (err) => {
    lastError = err instanceof Error ? err.message : 'PumpPortal WebSocket error';
  });

  socket.on('close', () => {
    connected = false;
    connecting = false;
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    if (wsInstance === socket) {
      wsInstance = null;
    }
    scheduleReconnect();
  });
}

export function startPumpPortalStream(): void {
  if (started) return;
  started = true;
  intentionallyStopped = false;
  connectInternal();
}

export function stopPumpPortalStream(): void {
  intentionallyStopped = true;
  started = false;
  clearTimers();
  if (wsInstance) {
    try {
      wsInstance.close();
    } catch {
      // Ignore close errors
    }
    wsInstance = null;
  }
  connected = false;
  connecting = false;
}

export function getPumpPortalStatus(): PumpPortalStatus {
  return {
    connected,
    connecting,
    endpoint: PUMPPORTAL_WS_URL,
    totalReceived,
    bufferSize: tokenBuffer.length,
    lastConnectedAt,
    lastTokenAt,
    lastError,
  };
}

export function getRecentPumpPortalTokens(
  limit = 30,
  maxAgeMs = 72 * 3_600_000
): PumpPortalNewToken[] {
  const cutoff = Date.now() - maxAgeMs;
  const clamped = Math.max(1, Math.min(MAX_BUFFER_SIZE, Math.floor(limit)));
  const out: PumpPortalNewToken[] = [];
  for (const token of tokenBuffer) {
    if (token.createdAtMs < cutoff) continue;
    out.push(token);
    if (out.length >= clamped) break;
  }
  return out;
}

export function getRecentPumpPortalMints(
  maxAgeMs = 72 * 3_600_000,
  limit = 60
): string[] {
  const cutoff = Date.now() - maxAgeMs;
  const candidates = tokenBuffer.filter((t) => t.createdAtMs >= cutoff);
  // Prioritize launches with non-trivial initial SOL buy / bonding curve activity, then newest
  const ranked = [...candidates].sort((a, b) => {
    const aHasBuy = a.solAmount >= 0.1 || a.marketCapSol >= 30 ? 1 : 0;
    const bHasBuy = b.solAmount >= 0.1 || b.marketCapSol >= 30 ? 1 : 0;
    if (bHasBuy !== aHasBuy) return bHasBuy - aHasBuy;
    if (Math.abs(b.solAmount - a.solAmount) >= 0.5) return b.solAmount - a.solAmount;
    return b.createdAtMs - a.createdAtMs;
  });
  return ranked.slice(0, Math.max(1, limit)).map((t) => t.mint);
}

export function getPumpPortalTokenMeta(mint: string): PumpPortalNewToken | null {
  if (!mint) return null;
  return tokenByMint.get(mint) ?? null;
}
