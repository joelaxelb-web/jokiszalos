import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Fuel, RefreshCw, ChevronDown } from 'lucide-react';
import type { GasCongestionLevel, NetworkGasFeesResponse } from '../types/solana';
import type { HolidayThemeId } from '../utils/festiveTheme';

interface HeaderGasFeeWidgetProps {
  holidayTheme?: HolidayThemeId;
  variant?: 'desktop' | 'mobile';
}

function getCongestionDotClass(level: GasCongestionLevel): string {
  switch (level) {
    case 'low':
      return 'bg-emerald-400';
    case 'normal':
      return 'bg-amber-400';
    case 'high':
      return 'bg-rose-400';
    default:
      return 'bg-slate-500';
  }
}

function getCongestionTextClass(level: GasCongestionLevel): string {
  switch (level) {
    case 'low':
      return 'text-emerald-300';
    case 'normal':
      return 'text-amber-300';
    case 'high':
      return 'text-rose-300';
    default:
      return 'text-slate-500';
  }
}

function getCongestionLabel(level: GasCongestionLevel): string {
  switch (level) {
    case 'low':
      return 'Low';
    case 'normal':
      return 'Normal';
    case 'high':
      return 'High';
    default:
      return 'N/A';
  }
}

function formatSolMicroLamports(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(val >= 10_000 ? 0 : 1)}K`;
  return `${Math.round(val)}`;
}

function formatGwei(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  if (val < 0.01) return val.toFixed(4);
  if (val < 0.1) return val.toFixed(3);
  if (val < 2) return val.toFixed(2);
  if (val < 20) return val.toFixed(1);
  return `${Math.round(val)}`;
}

export const HeaderGasFeeWidget: React.FC<HeaderGasFeeWidgetProps> = ({
  holidayTheme = 'default',
  variant = 'desktop',
}) => {
  const [data, setData] = useState<NetworkGasFeesResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [open, setOpen] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastFetchedRef = useRef<number>(0);

  const fetchGasFees = useCallback(async (force = false) => {
    setLoading(true);
    try {
      const qs = force ? '?refresh=1' : '';
      const resp = await fetch(`/api/network/gas-fees${qs}`, {
        headers: { Accept: 'application/json' },
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const json = (await resp.json()) as NetworkGasFeesResponse;
      setData(json);
      setError(null);
      lastFetchedRef.current = Date.now();
    } catch {
      setError('Gas RPC unavailable');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchGasFees(false);

    const intervalId = window.setInterval(() => {
      if (document.hidden) return;
      void fetchGasFees(false);
    }, 20_000);

    const onVisibility = () => {
      if (!document.hidden && Date.now() - lastFetchedRef.current > 20_000) {
        void fetchGasFees(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [fetchGasFees]);

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const ethItem = data?.evm.find((c) => c.chainId === 'ethereum') ?? null;
  const solCongestion = data?.solana.congestion ?? 'unavailable';
  const ethCongestion = ethItem?.congestion ?? 'unavailable';
  const overallCongestion: GasCongestionLevel =
    solCongestion === 'high' || ethCongestion === 'high'
      ? 'high'
      : solCongestion === 'normal' || ethCongestion === 'normal'
      ? 'normal'
      : solCongestion === 'low' || ethCongestion === 'low'
      ? 'low'
      : 'unavailable';

  const triggerClass =
    holidayTheme === 'moonlit_night'
      ? 'border-indigo-200/30 bg-[#1C2454]/85 text-indigo-100 hover:border-amber-200/60 hover:bg-[#27316E]'
      : holidayTheme === 'natal'
      ? 'border-emerald-400/35 bg-emerald-950/70 text-emerald-50 hover:border-amber-300/60 hover:bg-emerald-900/75'
      : 'border-white/15 bg-[#10192B] text-slate-200 hover:border-[#2DE2B1]/60 hover:bg-[#15223B]';

  const popoverClass =
    holidayTheme === 'moonlit_night'
      ? 'border-indigo-200/25 bg-[#141A3A]/95'
      : holidayTheme === 'natal'
      ? 'border-emerald-500/30 bg-[#0B1915]/95'
      : 'border-slate-700/80 bg-[#0B1220]/98';

  const updatedLabel = data?.updatedAt
    ? new Date(data.updatedAt).toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  return (
    <div ref={containerRef} className="relative shrink-0" translate="no">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Real-time Solana and EVM gas fees"
        title="Live Solana Priority Fee & EVM Gas Tracker"
        className={`notranslate inline-flex items-center gap-1.5 rounded-md border px-2 py-1.5 font-mono text-[11px] leading-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2DE2B1] ${
          variant === 'mobile' ? 'min-h-[30px]' : 'h-9'
        } ${triggerClass}`}
      >
        <span
          className={`h-1.5 w-1.5 rounded-full shrink-0 ${getCongestionDotClass(
            overallCongestion
          )} ${loading ? 'animate-pulse' : ''}`}
          aria-hidden="true"
        />
        <Fuel className="h-3.5 w-3.5 shrink-0 text-[#2DE2B1]" />
        <span className="inline-flex items-center gap-1 tabular-nums">
          <span className="text-slate-400">SOL</span>
          <span className="font-semibold text-slate-100">
            {data?.solana.status === 'ok'
              ? `${formatSolMicroLamports(data.solana.medianPriorityMicroLamports)}µL`
              : '—'}
          </span>
        </span>
        <span className="hidden xl:inline text-slate-600" aria-hidden="true">
          |
        </span>
        <span className="hidden xl:inline-flex items-center gap-1 tabular-nums">
          <span className="text-slate-400">ETH</span>
          <span className="font-semibold text-slate-100">
            {ethItem?.status === 'ok' ? `${formatGwei(ethItem.gasPriceGwei)}` : '—'}
          </span>
          <span className="text-[10px] text-slate-400">gwei</span>
        </span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 text-slate-400 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Live Network Gas Fees"
          className={`absolute ${
            variant === 'mobile' ? 'left-0' : 'right-0'
          } top-full mt-2 z-50 w-[min(320px,calc(100vw-24px))] rounded-xl border p-3.5 shadow-2xl backdrop-blur-md space-y-3 ${popoverClass}`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                <Fuel className="h-3.5 w-3.5 shrink-0 text-[#2DE2B1]" />
                <span>Live Network Gas Fees</span>
              </div>
              <p className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                {updatedLabel ? `Updated ${updatedLabel}` : 'Fetching live RPC data...'}
                {error ? ' · Retry pending' : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void fetchGasFees(true)}
              disabled={loading}
              aria-label="Refresh gas fees"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-700/80 bg-[#0F1623] text-slate-300 hover:border-[#2DE2B1]/50 hover:text-white disabled:opacity-50 transition-colors shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Solana Priority Fee Card */}
          <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span
                  className={`h-2 w-2 rounded-full ${getCongestionDotClass(solCongestion)}`}
                  aria-hidden="true"
                />
                <span className="text-xs font-semibold text-slate-100">Solana</span>
                <span className="font-mono text-[10px] text-slate-400">Priority</span>
              </div>
              <span
                className={`font-mono text-[10px] font-semibold uppercase ${getCongestionTextClass(
                  solCongestion
                )}`}
              >
                {getCongestionLabel(solCongestion)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
              <div>
                <span className="block text-[10px] text-slate-400">Median / Fast</span>
                <span className="font-semibold text-slate-100">
                  {data?.solana.status === 'ok'
                    ? `${formatSolMicroLamports(
                        data.solana.medianPriorityMicroLamports
                      )} / ${formatSolMicroLamports(
                        data.solana.fastPriorityMicroLamports
                      )} µL`
                    : 'Unavailable'}
                </span>
              </div>
              <div className="text-right">
                <span className="block text-[10px] text-slate-400">Est. Tx Fee</span>
                <span className="font-semibold text-emerald-300">
                  {data?.solana.estTxFeeSol !== null && data?.solana.estTxFeeSol !== undefined
                    ? `${data.solana.estTxFeeSol.toFixed(6)} SOL`
                    : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* EVM Networks List */}
          <div className="space-y-1.5">
            <p className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
              EVM Chains (Gwei)
            </p>
            <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800/80 bg-[#090D16]/70">
              {(data?.evm ?? []).map((chain) => (
                <div
                  key={chain.chainId}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`h-1.5 w-1.5 rounded-full shrink-0 ${getCongestionDotClass(
                        chain.congestion
                      )}`}
                      aria-hidden="true"
                    />
                    <span className="font-medium text-slate-200 truncate">{chain.label}</span>
                    <span className="font-mono text-[10px] text-slate-500 shrink-0">
                      {chain.shortLabel}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums shrink-0">
                    <span className="font-semibold text-slate-100">
                      {chain.status === 'ok' ? `${formatGwei(chain.gasPriceGwei)} gwei` : '—'}
                    </span>
                    <span
                      className={`text-[10px] font-medium ${getCongestionTextClass(
                        chain.congestion
                      )}`}
                    >
                      {getCongestionLabel(chain.congestion)}
                    </span>
                  </div>
                </div>
              ))}
              {!data && (
                <div className="px-2.5 py-3 text-center font-mono text-[11px] text-slate-500">
                  Loading live EVM gas prices...
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
