import { getSessionAuthHeaders } from './solanaWallet';

export type AlertInboxKind =
  | 'tp_hit'
  | 'sl_hit'
  | 'strict_signal'
  | 'whale_repeat'
  | 'volume_spike'
  | 'price_target';

export interface AlertInboxItem {
  id: string;
  kind: AlertInboxKind;
  symbol: string;
  mint: string;
  chainId: string;
  title: string;
  detail: string;
  priceUsd?: number;
  roiPct?: number;
  url?: string;
  createdAt: number;
  read: boolean;
}

const ALERT_INBOX_KEY = 'quenvora_alert_inbox_v1';
const MAX_INBOX_ITEMS = 80;
export const ALERT_INBOX_EVENT = 'qv:alert-inbox-updated';
const TELEGRAM_COOLDOWN_MS = 5 * 60_000;
const tgPushHistory = new Map<string, number>();

export function loadAlertInbox(): AlertInboxItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(ALERT_INBOX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is AlertInboxItem =>
        Boolean(x) &&
        typeof x === 'object' &&
        typeof (x as AlertInboxItem).id === 'string' &&
        typeof (x as AlertInboxItem).symbol === 'string' &&
        (x as { kind?: string }).kind !== 'judge_verdict'
    );
  } catch {
    return [];
  }
}

function saveAlertInbox(items: AlertInboxItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ALERT_INBOX_KEY, JSON.stringify(items.slice(0, MAX_INBOX_ITEMS)));
    window.dispatchEvent(new CustomEvent(ALERT_INBOX_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function pushAlertInboxItem(
  item: Omit<AlertInboxItem, 'createdAt' | 'read'> & { createdAt?: number }
): void {
  if (typeof window === 'undefined') return;
  const existing = loadAlertInbox();
  if (existing.some((e) => e.id === item.id)) return;
  const entry: AlertInboxItem = {
    ...item,
    createdAt: item.createdAt ?? Date.now(),
    read: false,
  };
  saveAlertInbox([entry, ...existing]);
}

export function markAllAlertInboxRead(): AlertInboxItem[] {
  const next = loadAlertInbox().map((item) => (item.read ? item : { ...item, read: true }));
  saveAlertInbox(next);
  return next;
}

export function markAlertInboxItemRead(id: string): AlertInboxItem[] {
  const next = loadAlertInbox().map((item) => (item.id === id ? { ...item, read: true } : item));
  saveAlertInbox(next);
  return next;
}

export function removeAlertInboxItem(id: string): AlertInboxItem[] {
  const next = loadAlertInbox().filter((item) => item.id !== id);
  saveAlertInbox(next);
  return next;
}

export function clearAlertInbox(): AlertInboxItem[] {
  saveAlertInbox([]);
  return [];
}

export function countUnreadAlertInbox(): number {
  return loadAlertInbox().filter((item) => !item.read).length;
}

/**
 * Forward TP/SL hits and qualified strict-selection signals to Telegram if the user
 * has an active Telegram subscription & verified session token. Silently skips otherwise.
 */
export function dispatchTelegramSignalAlert(params: {
  kind: 'tpsl_hit' | 'strict_signal';
  mint: string;
  symbol: string;
  name?: string;
  chainId?: string;
  priceUsd?: number;
  note: string;
  url?: string;
}): void {
  if (typeof window === 'undefined') return;
  const dedupeKey = `${params.kind}:${params.mint}:${params.note.slice(0, 24)}`;
  const now = Date.now();
  const lastAt = tgPushHistory.get(dedupeKey) ?? 0;
  if (now - lastAt < TELEGRAM_COOLDOWN_MS) return;
  tgPushHistory.set(dedupeKey, now);

  void fetch('/api/telegram/notify', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...getSessionAuthHeaders(),
    },
    body: JSON.stringify({
      kind: params.kind,
      mint: params.mint,
      symbol: params.symbol,
      name: params.name,
      chainId: params.chainId,
      priceUsd: params.priceUsd,
      note: params.note,
      url: params.url,
    }),
  }).catch(() => {
    // Silently skip when offline or Telegram not configured
  });
}
