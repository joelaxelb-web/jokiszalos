import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  BarChart2,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Search,
} from 'lucide-react';
import { ADAPTIVE_UPDATE_EVENT } from '../utils/adaptiveLearning';
import {
  getActiveSlCooldownEntries,
  type SlCooldownEntry,
} from '../utils/systemBrain';
import {
  formatSignedPct,
  getPumpFunChainMeta,
  shortenAddress,
} from '../utils/solanaWallet';

interface SlBanTrackerPanelProps {
  onInspectSymbol?: (mintOrSymbol: string) => void;
  refreshNonce?: number;
}

const BAN_WINDOW_MS = 48 * 3_600_000;

function formatRemaining(ms: number): string {
  if (ms <= 0) return 'Expired';
  const totalMin = Math.ceil(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h <= 0) return `${m}m left`;
  return `${h}h ${m}m left`;
}

export const SlBanTrackerPanel: React.FC<SlBanTrackerPanelProps> = React.memo(
  ({ onInspectSymbol, refreshNonce = 0 }) => {
    const [entries, setEntries] = useState<SlCooldownEntry[]>(() =>
      getActiveSlCooldownEntries()
    );
    const [expanded, setExpanded] = useState(false);
    const [search, setSearch] = useState('');
    const [chainFilter, setChainFilter] = useState<string>('all');
    const [sortBy, setSortBy] = useState<'recent' | 'expiring' | 'worst'>('recent');
    const [copiedMint, setCopiedMint] = useState<string | null>(null);
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
      const sync = () => {
        setEntries(getActiveSlCooldownEntries());
        setNow(Date.now());
      };
      sync();
      window.addEventListener(ADAPTIVE_UPDATE_EVENT, sync);
      const timer = window.setInterval(sync, 30_000);
      return () => {
        window.removeEventListener(ADAPTIVE_UPDATE_EVENT, sync);
        window.clearInterval(timer);
      };
    }, [refreshNonce]);

    const chainCounts = useMemo(() => {
      const map = new Map<string, { id: string; label: string; count: number }>();
      for (const e of entries) {
        const meta = getPumpFunChainMeta(e.chainId, e.mint);
        const prev = map.get(meta.id);
        if (prev) prev.count += 1;
        else map.set(meta.id, { id: meta.id, label: meta.shortLabel, count: 1 });
      }
      return Array.from(map.values()).sort((a, b) => b.count - a.count);
    }, [entries]);

    const activeChain =
      chainFilter === 'all' || chainCounts.some((c) => c.id === chainFilter)
        ? chainFilter
        : 'all';

    const filtered = useMemo(() => {
      const q = search.trim().toLowerCase();
      const list = entries.filter((e) => {
        if (activeChain !== 'all' && getPumpFunChainMeta(e.chainId, e.mint).id !== activeChain) {
          return false;
        }
        if (
          q &&
          !e.symbol.toLowerCase().includes(q) &&
          !e.mint.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      });
      list.sort((a, b) => {
        if (sortBy === 'expiring') return a.expiresAt - b.expiresAt;
        if (sortBy === 'worst') return a.roiPct - b.roiPct;
        return b.slAt - a.slAt;
      });
      return list;
    }, [entries, activeChain, search, sortBy]);

    const handleCopy = (mint: string) => {
      if (typeof navigator === 'undefined' || !navigator.clipboard) return;
      void navigator.clipboard.writeText(mint).then(() => {
        setCopiedMint(mint);
        window.setTimeout(() => setCopiedMint((prev) => (prev === mint ? null : prev)), 1500);
      });
    };

    const nextUnlockMs =
      entries.length > 0
        ? Math.min(...entries.map((e) => Math.max(0, e.expiresAt - now)))
        : null;

    return (
      <div className="rounded-xl border border-slate-800 bg-[#090D16] p-3.5 sm:p-4 space-y-3">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Ban className="h-4 w-4 text-rose-400 shrink-0" />
            <span className="text-xs sm:text-sm font-semibold text-slate-100">
              48-Hour Stop-Loss Ban Tracker
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                entries.length > 0
                  ? 'border-rose-500/40 bg-rose-500/12 text-rose-300'
                  : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              {entries.length} blocked
            </span>
            {nextUnlockMs !== null && (
              <span className="hidden sm:inline-flex items-center gap-1 font-mono text-[10px] text-slate-400 tabular-nums">
                <Clock className="h-3 w-3 text-slate-500" />
                Next unlock: {formatRemaining(nextUnlockMs)}
              </span>
            )}
          </div>
          <span className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#0F1623] px-2.5 py-1 text-[11px] font-medium text-slate-300 shrink-0">
            {expanded ? 'Hide' : 'Manage'}
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </span>
        </button>

        {expanded && (
          <div className="space-y-2.5 border-t border-slate-800/80 pt-3">
            <p className="text-[11px] leading-relaxed text-slate-400">
              Tokens that hit stop-loss are strictly isolated for 48 hours across scans and alerts to prevent repeat losses. Bans clear automatically once the countdown finishes.
            </p>

            {entries.length > 0 && (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter by symbol or mint..."
                    className="w-full rounded-lg border border-slate-800 bg-[#0F1623] py-1.5 pl-8 pr-3 font-mono text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-rose-500/45 focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                  <button
                    type="button"
                    onClick={() => setChainFilter('all')}
                    className={`rounded-md border px-2 py-1 font-semibold tabular-nums transition-colors ${
                      activeChain === 'all'
                        ? 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                        : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    ALL ({entries.length})
                  </button>
                  {chainCounts.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setChainFilter(c.id)}
                      className={`rounded-md border px-2 py-1 font-semibold tabular-nums transition-colors ${
                        activeChain === c.id
                          ? 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                          : 'border-slate-800 bg-[#0F1623] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {c.label} ({c.count})
                    </button>
                  ))}
                  <select
                    aria-label="Sort banned tokens"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'recent' | 'expiring' | 'worst')}
                    className="rounded-md border border-slate-800 bg-[#0F1623] px-2 py-1 text-slate-300"
                  >
                    <option value="recent">Newest SL</option>
                    <option value="expiring">Unlocking soon</option>
                    <option value="worst">Worst ROI</option>
                  </select>
                </div>
              </div>
            )}

            {filtered.length === 0 ? (
              <div className="rounded-lg border border-slate-800/80 bg-[#0F1623] px-3 py-3 text-[11px] text-slate-400">
                {entries.length === 0
                  ? 'No coins are currently under a 48-hour stop-loss ban.'
                  : 'No banned tokens match your current filter.'}
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
                {filtered.map((item) => {
                  const meta = getPumpFunChainMeta(item.chainId, item.mint);
                  const remainingMs = Math.max(0, item.expiresAt - now);
                  const remainingPct = Math.max(2, Math.min(100, (remainingMs / BAN_WINDOW_MS) * 100));
                  return (
                    <div
                      key={`${item.chainId}:${item.mint}`}
                      className="rounded-lg border border-slate-800 bg-[#0F1623] px-3 py-2.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="font-display text-xs font-bold text-slate-100">
                            {item.symbol}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${meta.badgeClass}`}
                          >
                            {meta.shortLabel}
                          </span>
                          <span className="rounded border border-rose-500/40 bg-rose-500/12 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-rose-300 tabular-nums">
                            {formatSignedPct(item.roiPct)}
                          </span>
                          {item.hits > 1 && (
                            <span className="font-mono text-[9.5px] text-amber-300 tabular-nums">
                              {item.hits}x SL
                            </span>
                          )}
                          <span className="font-mono text-[10px] text-slate-500">
                            {shortenAddress(item.mint, 4)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-mono text-[10px] text-rose-200 tabular-nums">
                            {formatRemaining(remainingMs)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopy(item.mint)}
                            title="Copy contract address"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-800 bg-[#090D16] text-slate-400 hover:border-slate-600 hover:text-slate-200"
                          >
                            {copiedMint === item.mint ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                          {onInspectSymbol && (
                            <button
                              type="button"
                              onClick={() => onInspectSymbol(item.mint || item.symbol)}
                              title={`Inspect ${item.symbol} chart`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 bg-slate-800/80 text-cyan-300 hover:border-cyan-500/45"
                            >
                              <BarChart2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="h-1.5 w-full rounded-full bg-slate-900 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-rose-500/80 to-amber-500/70 transition-all"
                          style={{ width: `${remainingPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);
