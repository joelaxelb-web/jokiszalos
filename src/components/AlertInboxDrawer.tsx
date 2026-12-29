import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCheck,
  ExternalLink,
  Gavel,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Waves,
  X,
} from 'lucide-react';
import {
  ALERT_INBOX_EVENT,
  clearAlertInbox,
  loadAlertInbox,
  markAlertInboxItemRead,
  markAllAlertInboxRead,
  removeAlertInboxItem,
  type AlertInboxItem,
  type AlertInboxKind,
} from '../utils/alertInbox';
import { formatPrice, formatSignedPct, getPumpFunChainMeta } from '../utils/solanaWallet';

interface AlertInboxDrawerProps {
  open: boolean;
  onClose: () => void;
  onOpenAlertsPage?: () => void;
}

type InboxFilter = 'all' | 'tpsl' | 'signals' | 'judge' | 'market';

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function getKindMeta(kind: AlertInboxKind): {
  icon: React.ReactNode;
  badge: string;
  accent: string;
} {
  if (kind === 'tp_hit') {
    return {
      icon: <TrendingUp className="h-3.5 w-3.5 text-emerald-300" />,
      badge: 'TP HIT',
      accent: 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300',
    };
  }
  if (kind === 'sl_hit') {
    return {
      icon: <TrendingDown className="h-3.5 w-3.5 text-rose-300" />,
      badge: 'SL HIT',
      accent: 'border-rose-500/40 bg-rose-500/12 text-rose-300',
    };
  }
  if (kind === 'strict_signal') {
    return {
      icon: <Sparkles className="h-3.5 w-3.5 text-cyan-300" />,
      badge: 'SIGNAL',
      accent: 'border-cyan-500/40 bg-cyan-500/12 text-cyan-200',
    };
  }
  if (kind === 'whale_repeat') {
    return {
      icon: <Waves className="h-3.5 w-3.5 text-violet-300" />,
      badge: 'WHALE',
      accent: 'border-violet-500/40 bg-violet-500/12 text-violet-200',
    };
  }
  if (kind === 'judge_verdict') {
    return {
      icon: <Gavel className="h-3.5 w-3.5 text-amber-300" />,
      badge: 'JUDGE',
      accent: 'border-amber-500/45 bg-amber-500/15 text-amber-200',
    };
  }
  return {
    icon: <Bell className="h-3.5 w-3.5 text-amber-300" />,
    badge: kind === 'price_target' ? 'TARGET' : 'VOLUME',
    accent: 'border-amber-500/40 bg-amber-500/12 text-amber-200',
  };
}

export const AlertInboxDrawer: React.FC<AlertInboxDrawerProps> = ({
  open,
  onClose,
  onOpenAlertsPage,
}) => {
  const [items, setItems] = useState<AlertInboxItem[]>(() => loadAlertInbox());
  const [filter, setFilter] = useState<InboxFilter>('all');

  useEffect(() => {
    const sync = () => setItems(loadAlertInbox());
    sync();
    window.addEventListener(ALERT_INBOX_EVENT, sync);
    return () => window.removeEventListener(ALERT_INBOX_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const unreadCount = useMemo(() => items.filter((i) => !i.read).length, [items]);

  const filtered = useMemo(() => {
    if (filter === 'tpsl') return items.filter((i) => i.kind === 'tp_hit' || i.kind === 'sl_hit');
    if (filter === 'signals') return items.filter((i) => i.kind === 'strict_signal');
    if (filter === 'judge') return items.filter((i) => i.kind === 'judge_verdict');
    if (filter === 'market') {
      return items.filter(
        (i) => i.kind === 'whale_repeat' || i.kind === 'volume_spike' || i.kind === 'price_target'
      );
    }
    return items;
  }, [items, filter]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex justify-end items-end sm:items-stretch">
      <button
        type="button"
        aria-label="Close alert inbox"
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Alert Inbox"
        className="relative z-10 flex w-full sm:max-w-md max-h-[85vh] sm:max-h-full sm:h-full flex-col rounded-t-2xl sm:rounded-none border-t sm:border-t-0 sm:border-l border-slate-700/80 bg-[#090D16] shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <Bell className="h-4 w-4 text-cyan-400 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-100 truncate">Alert Inbox</h2>
            {unreadCount > 0 && (
              <span className="rounded-md border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-200 tabular-nums">
                {unreadCount} new
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => setItems(markAllAlertInboxRead())}
                title="Mark all read"
                className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-700 bg-[#0F1623] px-2 text-[11px] text-slate-300 hover:border-cyan-500/45 hover:text-cyan-200"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Read all</span>
              </button>
            )}
            {items.length > 0 && (
              <button
                type="button"
                onClick={() => setItems(clearAlertInbox())}
                title="Clear inbox"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 bg-[#0F1623] text-slate-400 hover:border-rose-500/45 hover:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-700 bg-[#0F1623] text-slate-300 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 border-b border-slate-800/80 px-4 py-2 overflow-x-auto">
          {(
            [
              { id: 'all', label: `All (${items.length})` },
              { id: 'tpsl', label: 'TP / SL' },
              { id: 'signals', label: 'Signals' },
              { id: 'judge', label: 'Judge' },
              { id: 'market', label: 'Market' },
            ] as Array<{ id: InboxFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                filter === tab.id
                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <Bell className="h-6 w-6 text-slate-600" />
              <p className="text-xs font-medium text-slate-300">No alerts yet</p>
              <p className="max-w-[240px] text-[11px] text-slate-500">
                TP/SL hits, strict signals, whale buys, and volume spikes appear here automatically.
              </p>
            </div>
          ) : (
            filtered.map((item) => {
              const meta = getKindMeta(item.kind);
              const chain = getPumpFunChainMeta(item.chainId, item.mint);
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    if (!item.read) setItems(markAlertInboxItemRead(item.id));
                  }}
                  className={`rounded-xl border p-3 transition-colors space-y-1.5 ${
                    item.read
                      ? 'border-slate-800/80 bg-[#0C121E]'
                      : 'border-cyan-500/35 bg-[#0F1726]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                      {meta.icon}
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${meta.accent}`}
                      >
                        {meta.badge}
                      </span>
                      <span className="rounded border border-slate-700/80 bg-slate-800/70 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300">
                        {chain.shortLabel}
                      </span>
                      {!item.read && (
                        <span
                          aria-label="Unread"
                          className="h-1.5 w-1.5 rounded-full bg-cyan-400 shrink-0"
                        />
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                        {formatRelativeTime(item.createdAt)}
                      </span>
                      <button
                        type="button"
                        aria-label="Dismiss alert"
                        onClick={(e) => {
                          e.stopPropagation();
                          setItems(removeAlertInboxItem(item.id));
                        }}
                        className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-rose-300"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-100 truncate">{item.title}</p>
                    {typeof item.roiPct === 'number' ? (
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                          item.roiPct >= 0 ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {formatSignedPct(item.roiPct)}
                      </span>
                    ) : typeof item.priceUsd === 'number' && item.priceUsd > 0 ? (
                      <span className="font-mono text-[11px] text-slate-300 tabular-nums shrink-0">
                        {formatPrice(item.priceUsd)}
                      </span>
                    ) : null}
                  </div>

                  <p className="text-[11px] text-slate-400">{item.detail}</p>

                  {item.url && /^https?:\/\//i.test(item.url) && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 pt-0.5 text-[10.5px] font-medium text-cyan-300 hover:text-cyan-200"
                    >
                      <span>Open chart</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              );
            })
          )}
        </div>

        {onOpenAlertsPage && (
          <div className="border-t border-slate-800 px-4 py-2.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAlertsPage();
              }}
              className="w-full rounded-lg border border-slate-700 bg-[#0F1623] py-2 text-xs font-medium text-cyan-300 hover:border-cyan-500/45 hover:bg-cyan-500/10 transition-colors"
            >
              Open Telegram &amp; Alert Settings
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};
