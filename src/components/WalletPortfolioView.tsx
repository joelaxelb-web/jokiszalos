import React, { useCallback, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Link2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  CoinRecentActivityItem,
  SavedWalletLoginRecord,
  WalletProviderType,
  WalletSession,
  WalletTxHistoryItem,
  WeeklyPnlBarPoint,
} from '../types/solana';
import {
  buildChainDexTradeUrl,
  buildChainExplorerAccountUrl,
  buildChainExplorerTxUrl,
  buildPumpFunTradeUrl,
  deleteSavedWalletRecord,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getChainDexLabel,
  getChainExplorerLabel,
  getPumpFunChainMeta,
  getWalletEnvironmentDiagnostics,
  isValidEvmAddress,
  shortenAddress,
  updateSavedWalletLabel,
  type EvmWalletType,
} from '../utils/solanaWallet';
import { downloadCsvFile } from '../utils/csvExport';

interface WalletPortfolioViewProps {
  session: WalletSession;
  refreshing: boolean;
  refreshStatus?: {
    attempt: number;
    maxAttempts: number;
    phase: string;
  } | null;
  refreshError?: string | null;
  savedWallets?: SavedWalletLoginRecord[];
  onRefreshSavedWallets?: () => void;
  weeklyPnl: WeeklyPnlBarPoint[];
  walletTransactions: WalletTxHistoryItem[];
  coinActivities: CoinRecentActivityItem[];
  txLoading: boolean;
  txError: string | null;
  onRefreshWallet: () => void;
  onDismissRefreshError?: () => void;
  onRefreshTransactions: () => void;
  onDisconnect: () => void;
  onUpgradeAuth: (provider: 'phantom' | 'solflare' | 'bitget') => void;
  onUpgradeEvmAuth?: (provider: EvmWalletType) => void;
  onUpgradeOnChainAuth?: (provider: 'phantom' | 'solflare' | 'bitget') => void;
  onInspectMint: (mint: string) => void;
}

const PROVIDER_LABELS: Record<WalletProviderType, string> = {
  phantom: 'Phantom Wallet',
  solflare: 'Solflare Wallet',
  backpack: 'Backpack Wallet',
  bitget: 'Bitget Wallet',
  metamask: 'MetaMask (EVM)',
  rabby: 'Rabby Wallet (EVM)',
  okx: 'OKX Wallet (EVM)',
  coinbase: 'Coinbase Wallet (EVM)',
  trust: 'Trust Wallet (EVM)',
  evm: 'Web3 Wallet (EVM)',
  manual: 'Address Watch Mode',
};

type PnlUnitMode = 'usd' | 'sol';

function formatSignedUsd(value: number): string {
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${value >= 0 ? '+' : '-'}$${formatted}`;
}

function formatSignedSol(value: number): string {
  const abs = Math.abs(value);
  return `${value >= 0 ? '+' : '-'}${abs.toFixed(4)} SOL`;
}

const PNL_CHART_MARGIN = { top: 8, right: 12, left: 4, bottom: 4 };
const PNL_AXIS_TICK = { fill: '#94a3b8', fontSize: 11 };
const PNL_X_AXIS_LINE = { stroke: '#1e293b' };
const PNL_TOOLTIP_CURSOR = { fill: 'rgba(148, 163, 184, 0.08)' };
const PNL_BAR_RADIUS: [number, number, number, number] = [4, 4, 0, 0];

const WeeklyPnlTooltipContent: React.FC<{
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: WeeklyPnlBarPoint }>;
  pnlUnit: PnlUnitMode;
}> = ({ active, payload, pnlUnit }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  const isProfit = point.realizedPnlUsd >= 0;
  return (
    <div className="rounded-lg border border-slate-700 bg-[#0F1623] px-3.5 py-2.5 shadow-xl text-xs space-y-1.5">
      <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-1">
        <span className="font-semibold text-slate-100">
          Week {point.weekLabel}
        </span>
        <span
          className={`font-mono font-semibold tabular-nums ${
            isProfit ? 'text-emerald-400' : 'text-red-400'
          }`}
        >
          {pnlUnit === 'usd'
            ? formatSignedUsd(point.realizedPnlUsd)
            : formatSignedSol(point.realizedPnlSol)}
        </span>
      </div>
      <div className="space-y-0.5 font-mono text-[11px] tabular-nums text-slate-300">
        <div className="flex justify-between gap-4">
          <span className="text-slate-400">Net PNL USD:</span>
          <span>{formatSignedUsd(point.realizedPnlUsd)}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-400">Net PNL SOL:</span>
          <span>{formatSignedSol(point.realizedPnlSol)}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-400">Inflow / Outflow:</span>
          <span>
            +{point.inflowSol.toFixed(3)} / -{point.outflowSol.toFixed(3)} SOL
          </span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-slate-400">Activity &amp; Fees:</span>
          <span>
            {point.txCount} tx ({point.swapCount} swap) · {point.feesSol.toFixed(4)} SOL
          </span>
        </div>
      </div>
    </div>
  );
};

export const WalletPortfolioView: React.FC<WalletPortfolioViewProps> = ({
  session,
  refreshing,
  refreshStatus,
  refreshError,
  savedWallets = [],
  onRefreshSavedWallets,
  weeklyPnl,
  walletTransactions,
  coinActivities,
  txLoading,
  txError,
  onRefreshWallet,
  onDismissRefreshError,
  onRefreshTransactions,
  onDisconnect,
  onUpgradeAuth,
  onUpgradeEvmAuth,
  onUpgradeOnChainAuth,
  onInspectMint,
}) => {
  const [copied, setCopied] = useState(false);
  const [pnlUnit, setPnlUnit] = useState<PnlUnitMode>('usd');
  const [perfBasis, setPerfBasis] = useState<'change24h' | 'valueUsd'>('change24h');
  const [highlightedMint, setHighlightedMint] = useState<string | null>(null);
  const [showSavedWallets, setShowSavedWallets] = useState(false);
  const [editingAddr, setEditingAddr] = useState<string | null>(null);
  const [editingLabelVal, setEditingLabelVal] = useState('');
  const [savingRegistryBusy, setSavingRegistryBusy] = useState<string | null>(null);
  const [savedWalletsRefreshing, setSavedWalletsRefreshing] = useState(false);
  const holdingRowRefs = React.useRef<Record<string, HTMLTableRowElement | null>>({});

  const isEvmWallet = Boolean(session.isEvm) || isValidEvmAddress(session.address);
  const chainMeta = getPumpFunChainMeta(session.walletChain, session.address);
  const nativeSymbol = session.nativeSymbol || (isEvmWallet ? chainMeta.nativeSymbol : 'SOL');
  const nativeBalance =
    typeof session.nativeBalance === 'number' ? session.nativeBalance : session.solBalance;
  const nativePriceUsd =
    typeof session.nativePriceUsd === 'number' ? session.nativePriceUsd : session.solPriceUsd;
  const nativeUsdValue =
    typeof session.nativeUsdValue === 'number' ? session.nativeUsdValue : session.solUsdValue;
  const explorerLabel = getChainExplorerLabel(session.walletChain, session.address);
  const accountExplorerUrl = buildChainExplorerAccountUrl(session.address, session.walletChain);

  const formatPnlYAxis = useCallback(
    (val: number) =>
      pnlUnit === 'usd'
        ? `${val >= 0 ? '' : '-'}$${
            Math.abs(val) >= 1000
              ? `${(Math.abs(val) / 1000).toFixed(1)}k`
              : Math.abs(val).toFixed(0)
          }`
        : `${val.toFixed(2)}`,
    [pnlUnit]
  );

  const renderWeeklyPnlTooltip = useCallback(
    (props: { active?: boolean; payload?: ReadonlyArray<{ payload?: WeeklyPnlBarPoint }> }) => (
      <WeeklyPnlTooltipContent
        active={props.active}
        payload={props.payload}
        pnlUnit={pnlUnit}
      />
    ),
    [pnlUnit]
  );

  const portfolioPerformance = useMemo(() => {
    const priced = session.tokens.filter((t) => t.priceUsd > 0);
    if (priced.length === 0) {
      return {
        pricedCount: 0,
        bestToken: null,
        worstToken: null,
        rankedTokens: [],
        totalHoldingsUsd: 0,
      };
    }

    const totalHoldingsUsd = priced.reduce((acc, t) => acc + t.valueUsd, 0);
    const rankedByPerf = [...priced].sort((a, b) =>
      perfBasis === 'change24h'
        ? b.change24h - a.change24h || b.valueUsd - a.valueUsd
        : b.valueUsd - a.valueUsd || b.change24h - a.change24h
    );

    const bestToken = rankedByPerf[0] ?? null;
    const worstToken = rankedByPerf.length > 1 ? rankedByPerf[rankedByPerf.length - 1] : null;

    return {
      pricedCount: priced.length,
      bestToken,
      worstToken,
      rankedTokens: rankedByPerf,
      totalHoldingsUsd,
    };
  }, [session.tokens, perfBasis]);

  const handleFocusTokenInTable = (mint: string) => {
    setHighlightedMint((prev) => (prev === mint ? null : mint));
    const el = holdingRowRefs.current[mint];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const pnlStats = useMemo(() => {
    const totalUsd = weeklyPnl.reduce((acc, w) => acc + w.realizedPnlUsd, 0);
    const totalSol = weeklyPnl.reduce((acc, w) => acc + w.realizedPnlSol, 0);
    const totalTx = weeklyPnl.reduce((acc, w) => acc + w.txCount, 0);
    const totalSwaps = weeklyPnl.reduce((acc, w) => acc + w.swapCount, 0);
    const totalFeesSol = weeklyPnl.reduce((acc, w) => acc + w.feesSol, 0);
    const bestWeek =
      weeklyPnl.length > 0
        ? weeklyPnl.reduce((best, cur) =>
            cur.realizedPnlUsd > best.realizedPnlUsd ? cur : best
          )
        : null;
    const positiveWeeks = weeklyPnl.filter((w) => w.realizedPnlUsd > 0).length;

    return {
      totalUsd,
      totalSol,
      totalTx,
      totalSwaps,
      totalFeesSol,
      bestWeek,
      positiveWeeks,
    };
  }, [weeklyPnl]);

  const handleCopyAddress = async () => {
    try {
      await navigator.clipboard.writeText(session.address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be restricted in some environments
    }
  };

  // Export CSV: Combined Weekly PNL & Transaction History for trading bookkeeping
  const handleExportBookkeepingCsv = () => {
    if (weeklyPnl.length === 0 && walletTransactions.length === 0) return;

    const header = [
      'Category',
      'Period_Or_Date',
      'Description_Or_Type',
      'Net_PNL_USD',
      'Net_PNL_SOL_Or_Delta',
      'Inflow_SOL',
      'Outflow_SOL',
      'Gas_Fee_SOL',
      'Tx_Count_Or_Status',
      'Signature_Or_Wallet',
      'Explorer_URL',
    ];

    const rows: string[][] = [];
    const walletExplorerUrl = buildChainExplorerAccountUrl(session.address, session.walletChain);

    for (const w of weeklyPnl) {
      rows.push([
        'WEEKLY_PNL',
        w.weekLabel,
        `Week ${w.weekKey} (${w.swapCount} swaps)`,
        w.realizedPnlUsd.toFixed(2),
        w.realizedPnlSol.toFixed(6),
        w.inflowSol.toFixed(6),
        w.outflowSol.toFixed(6),
        w.feesSol.toFixed(6),
        `${w.txCount} tx`,
        session.address,
        walletExplorerUrl,
      ]);
    }

    for (const tx of walletTransactions) {
      const estUsd = tx.solDelta * (session.solPriceUsd || 0);
      rows.push([
        'TX_HISTORY',
        tx.timestamp,
        tx.txType,
        estUsd.toFixed(2),
        tx.solDelta.toFixed(6),
        tx.solDelta > 0 ? tx.solDelta.toFixed(6) : '0',
        tx.solDelta < 0 ? Math.abs(tx.solDelta).toFixed(6) : '0',
        tx.feeSol.toFixed(6),
        tx.status,
        tx.signature,
        tx.explorerUrl,
      ]);
    }

    downloadCsvFile(
      `quenvora-bookkeeping-pnl-tx-${session.address.slice(0, 6)}.csv`,
      header,
      rows
    );
  };

  // Download Report: Dedicated walletTransactions CSV formatted cleanly for Excel analysis
  const handleDownloadTransactionsReport = () => {
    if (walletTransactions.length === 0) return;

    const header = [
      'ISO_Date',
      'Local_Time',
      'Transaction_Type',
      'Status',
      'SOL_Delta',
      'Est_Value_USD',
      'Gas_Fee_SOL',
      'Slot',
      'Signature',
      'Explorer_URL',
    ];

    const rows = walletTransactions.map((tx) => {
      const d = new Date(tx.timestamp);
      const estUsd = tx.solDelta * (session.solPriceUsd || 0);
      return [
        tx.timestamp,
        Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-US'),
        tx.txType,
        tx.status,
        tx.solDelta.toFixed(6),
        estUsd.toFixed(2),
        tx.feeSol.toFixed(6),
        tx.slot,
        tx.signature,
        tx.explorerUrl,
      ];
    });

    downloadCsvFile(
      `quenvora-transactions-report-${session.address.slice(0, 6)}.csv`,
      header,
      rows
    );
  };

  return (
    <div className="space-y-6">
      {/* Wallet Connection & Cryptographic Verification Card */}
      <div className="rounded-xl border border-white/[0.10] bg-[#10192B] p-4 sm:p-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
                <Wallet className="h-3.5 w-3.5 text-emerald-400" />
                {PROVIDER_LABELS[session.provider] || session.provider.toUpperCase()}
              </span>
              <span
                translate="no"
                className={`notranslate rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${chainMeta.badgeClass}`}
              >
                {chainMeta.label}
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              {session.onChainVerified ? (
                <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  On-Chain Signature Verified
                </span>
              ) : session.verified ? (
                <span className="inline-flex items-center gap-1 font-medium text-cyan-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {session.authMethod === 'evm_typed_data_v4'
                    ? 'EIP-712 QuenvoraSignLogin Verified'
                    : isEvmWallet || session.authMethod === 'evm_personal_sign'
                    ? 'EVM personal_sign Verified'
                    : 'Ed25519 Signature Verified'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-medium text-amber-400">
                  <Eye className="h-3.5 w-3.5" />
                  Read-Only (Unsigned)
                </span>
              )}
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span
                className="inline-flex items-center gap-1 font-mono text-[11px] text-[#2DE2B1]/90"
                title="Your wallet session is privately isolated and remains connected until you disconnect manually"
              >
                Private Session · Manual Disconnect
              </span>
              {session.rpcEndpoint && (
                <>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span translate="no" className="notranslate font-mono text-slate-400 break-all">
                    RPC: {new URL(session.rpcEndpoint).hostname}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <p translate="no" className="notranslate font-mono text-sm sm:text-base font-semibold text-slate-50 break-all">
                {session.address}
              </p>
              <button
                type="button"
                onClick={handleCopyAddress}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2 py-1 text-xs text-slate-300 hover:text-white transition-colors"
              >
                {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <a
                href={accountExplorerUrl}
                target="_blank"
                rel="noopener noreferrer"
                translate="no"
                className="notranslate inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/60 px-2 py-1 text-xs text-slate-300 hover:text-white transition-colors"
              >
                <span>{explorerLabel}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            {(session.onChainTxSignature || session.signature) && (
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500">
                <span>
                  {session.onChainVerified ? 'On-Chain TX:' : 'Signature Proof:'}{' '}
                  <span translate="no" className="notranslate">
                    {shortenAddress(session.onChainTxSignature || session.signature || '', 12)}
                  </span>
                </span>
                {session.verifiedAt && (
                  <span translate="no" className="notranslate">
                    · {new Date(session.verifiedAt).toLocaleTimeString('en-US')}
                  </span>
                )}
                {session.onChainTxSignature && (
                  <a
                    href={buildChainExplorerTxUrl(session.onChainTxSignature, 'solana')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                  >
                    <span>
                      View on{' '}
                      <span translate="no" className="notranslate">
                        Solscan
                      </span>
                    </span>
                    <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!isEvmWallet && !session.onChainVerified && onUpgradeOnChainAuth && (
              <button
                type="button"
                onClick={() =>
                  onUpgradeOnChainAuth(
                    session.provider === 'phantom' ||
                      session.provider === 'solflare' ||
                      session.provider === 'bitget'
                      ? session.provider
                      : 'phantom'
                  )
                }
                className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors whitespace-nowrap"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>Verify On-Chain (Memo Tx)</span>
              </button>
            )}
            {!isEvmWallet && !session.verified && (
              <>
                <button
                  type="button"
                  onClick={() => onUpgradeAuth('phantom')}
                  className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
                >
                  Ed25519 Phantom
                </button>
                <button
                  type="button"
                  onClick={() => onUpgradeAuth('bitget')}
                  className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 transition-colors whitespace-nowrap"
                >
                  Ed25519 Bitget
                </button>
                <button
                  type="button"
                  onClick={() => onUpgradeAuth('solflare')}
                  className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors whitespace-nowrap"
                >
                  Ed25519 Solflare
                </button>
              </>
            )}
            {isEvmWallet && !session.verified && onUpgradeEvmAuth && (
              <>
                <button
                  type="button"
                  onClick={() => onUpgradeEvmAuth('metamask')}
                  className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/20 transition-colors whitespace-nowrap"
                >
                  Sign MetaMask
                </button>
                <button
                  type="button"
                  onClick={() => onUpgradeEvmAuth('evm')}
                  className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 transition-colors whitespace-normal sm:whitespace-nowrap"
                >
                  Sign EVM (OKX / Phantom / Bitget)
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onRefreshWallet}
              disabled={refreshing}
              className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>
                {refreshing && refreshStatus
                  ? `Syncing (${refreshStatus.attempt}/${refreshStatus.maxAttempts})...`
                  : refreshing
                  ? 'Syncing...'
                  : 'Sync RPC'}
              </span>
            </button>
            <button
              type="button"
              onClick={onDisconnect}
              className="inline-flex min-h-[38px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-medium text-red-300 hover:bg-red-500/20 transition-colors whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              Disconnect Wallet
            </button>
          </div>
        </div>

        {/* Visual Loading State & Timeout/Attempt Progress Bar */}
        {refreshing && (
          <div className="mt-4 rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-2 font-medium text-sky-200">
                <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-400" />
                {refreshStatus?.phase || 'Syncing balances & SPL tokens via Solana RPC...'}
              </span>
              <span className="font-mono text-[11px] text-sky-300 tabular-nums">
                Attempt {refreshStatus?.attempt ?? 1}/{refreshStatus?.maxAttempts ?? 3} · Timeout 12s
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-sky-400 transition-all duration-300"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      ((refreshStatus?.attempt ?? 1) / (refreshStatus?.maxAttempts ?? 3)) * 100
                    )
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* RPC / Wallet Verification Retry Alert Banner */}
        {refreshError && !refreshing && (
          <div
            role="alert"
            className="mt-4 flex flex-col gap-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-100 md:flex-row md:items-center md:justify-between"
          >
            <div className="flex items-start gap-2.5 min-w-0 md:flex-1">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div className="min-w-0 space-y-0.5">
                <p className="font-semibold text-amber-200">
                  {/(phantom|solflare|bitget|extension|signature|iframe|ekstensi|tanda tangan)/i.test(refreshError)
                    ? 'Extension Wallet Connection Issue'
                    : 'RPC Wallet Sync Issue'}
                </p>
                <p className="leading-relaxed text-amber-100/90">{refreshError}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 md:shrink-0">
              {getWalletEnvironmentDiagnostics().inIframe &&
                /(phantom|solflare|bitget|extension|iframe|ekstensi)/i.test(refreshError) && (
                  <a
                    href={getWalletEnvironmentDiagnostics().currentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-300 transition-colors whitespace-nowrap"
                  >
                    <span>Open in New Tab</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              <button
                type="button"
                onClick={onRefreshWallet}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-300 disabled:opacity-70 transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>{refreshing ? 'Refreshing...' : 'Retry'}</span>
              </button>
              {onDismissRefreshError && (
                <button
                  type="button"
                  onClick={onDismissRefreshError}
                  aria-label="Close RPC warning"
                  className="rounded-lg border border-amber-400/30 p-1.5 text-amber-200 hover:bg-amber-500/20"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Balance KPI Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-slate-400">Estimated Portfolio Value</p>
            <span className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              LIVE · 5s Sync
            </span>
          </div>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-bold text-slate-50 tabular-nums">
            ${session.totalUsdValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {isEvmWallet
              ? `${nativeSymbol} (${chainMeta.label}) + detected assets`
              : 'SOL + all priced SPL tokens'}
            {session.fetchedAt ? ` · ${new Date(session.fetchedAt).toLocaleTimeString('en-US')}` : ''}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5">
          <p className="text-xs text-slate-400">
            Native {nativeSymbol} Balance ({chainMeta.shortLabel})
          </p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-bold text-slate-50 tabular-nums">
            {nativeBalance.toFixed(4)} {nativeSymbol}
          </p>
          <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
            Value: ${nativeUsdValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ({formatPrice(nativePriceUsd)}/{nativeSymbol})
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5">
          <p className="text-xs text-slate-400">
            {isEvmWallet ? 'Multi-Chain (EVM)' : 'SPL'} Token Holdings
          </p>
          <p className="mt-1.5 font-mono text-xl sm:text-2xl font-bold text-slate-50 tabular-nums">
            {session.tokens.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {isEvmWallet
              ? `Primary network: ${chainMeta.label} · Cross-chain active`
              : 'Active SPL Tokens & Token-2022'}
          </p>
        </div>
      </div>

      {/* Interactive Best & Worst Portfolio Coin Performance Spotlight */}
      <section
        aria-label="Portfolio Best and Worst Coin Performance Spotlight"
        className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4"
      >
        <div className="flex flex-col gap-3 border-b border-slate-800 pb-3.5 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-sm font-semibold leading-snug text-slate-100 text-balance">
              Portfolio Performance Spotlight · Best &amp; Worst Coins
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
              Click any card or comparison bar to highlight the coin position directly in the portfolio table
            </p>
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1 self-start md:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setPerfBasis('change24h')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                perfBasis === 'change24h'
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              24h Change (%)
            </button>
            <button
              type="button"
              onClick={() => setPerfBasis('valueUsd')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                perfBasis === 'valueUsd'
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Position Value ($)
            </button>
          </div>
        </div>

        {portfolioPerformance.pricedCount === 0 ? (
          <p className="text-xs text-slate-400">
            No SPL tokens with active market pricing found in this portfolio to compare performance.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Best Performer Card */}
              {portfolioPerformance.bestToken && (() => {
                const best = portfolioPerformance.bestToken;
                const isSelected = highlightedMint === best.mint;
                const weightPct =
                  portfolioPerformance.totalHoldingsUsd > 0
                    ? (best.valueUsd / portfolioPerformance.totalHoldingsUsd) * 100
                    : 0;
                return (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => handleFocusTokenInTable(best.mint)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleFocusTokenInTable(best.mint);
                      }
                    }}
                    className={`cursor-pointer rounded-lg border p-4 transition-colors space-y-3 ${
                      isSelected
                        ? 'border-emerald-400 bg-emerald-500/10'
                        : 'border-emerald-500/30 bg-[#090D16] hover:border-emerald-400/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TrendingUp className="h-4 w-4 text-emerald-400 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-[11px] font-medium text-emerald-400">
                            Best Performer ({perfBasis === 'change24h' ? '24h Return' : 'Largest Position'})
                          </p>
                          <p className="font-display text-base font-bold text-slate-100 truncate">
                            {best.symbol}{' '}
                            <span className="font-normal text-xs text-slate-400">· {best.name}</span>
                          </p>
                        </div>
                      </div>

                      <div className="text-right font-mono tabular-nums shrink-0">
                        <p
                          className={`text-base font-bold ${
                            best.change24h >= 0 ? 'text-emerald-400' : 'text-amber-300'
                          }`}
                        >
                          {formatSignedPct(best.change24h)}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          ${best.valueUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between font-mono text-[11px] text-slate-400 tabular-nums">
                        <span>Price {formatPrice(best.priceUsd)}</span>
                        <span>Weight {weightPct.toFixed(1)}% of SPL tokens</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all"
                          style={{
                            width: `${Math.max(12, Math.min(100, perfBasis === 'change24h' ? 50 + best.change24h : weightPct))}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                      <span className="text-slate-400">
                        {isSelected ? 'Highlighted in table ✓' : 'Click to highlight in table'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {(() => {
                          const bestChain = best.chainId || session.walletChain;
                          const bestDex = getChainDexLabel(bestChain, best.mint);
                          return (
                            <>
                              <a
                                href={buildChainDexTradeUrl({ action: 'buy', mint: best.mint, chainId: bestChain })}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title={`Open ${bestDex} to buy ${best.symbol}`}
                                className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 font-medium text-emerald-300 hover:bg-emerald-500/25"
                              >
                                <span>Buy {bestDex === 'Jupiter' ? 'Jup' : 'Pump'}</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                              <a
                                href={buildChainDexTradeUrl({ action: 'sell', mint: best.mint, chainId: bestChain })}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title={`Open ${bestDex} to sell ${best.symbol}`}
                                className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-2 py-1 font-medium text-red-300 hover:bg-red-500/25"
                              >
                                <span>Sell {bestDex === 'Jupiter' ? 'Jup' : 'Pump'}</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                              <a
                                href={buildPumpFunTradeUrl(best.mint, bestChain)}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title="Trade this token directly on Pump.fun"
                                className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 font-medium text-cyan-200 hover:bg-cyan-500/20"
                              >
                                <span>Pump.fun</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            </>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInspectMint(best.mint);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>Analyze</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Worst Performer Card */}
              {portfolioPerformance.worstToken ? (() => {
                const worst = portfolioPerformance.worstToken;
                const isSelected = highlightedMint === worst.mint;
                const weightPct =
                  portfolioPerformance.totalHoldingsUsd > 0
                    ? (worst.valueUsd / portfolioPerformance.totalHoldingsUsd) * 100
                    : 0;
                return (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => handleFocusTokenInTable(worst.mint)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleFocusTokenInTable(worst.mint);
                      }
                    }}
                    className={`cursor-pointer rounded-lg border p-4 transition-colors space-y-3 ${
                      isSelected
                        ? 'border-red-400 bg-red-500/10'
                        : 'border-red-500/30 bg-[#090D16] hover:border-red-400/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TrendingDown className="h-4 w-4 text-red-400 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-[11px] font-medium text-red-400">
                            Worst Performer ({perfBasis === 'change24h' ? '24h Drawdown' : 'Smallest Position'})
                          </p>
                          <p className="font-display text-base font-bold text-slate-100 truncate">
                            {worst.symbol}{' '}
                            <span className="font-normal text-xs text-slate-400">· {worst.name}</span>
                          </p>
                        </div>
                      </div>

                      <div className="text-right font-mono tabular-nums shrink-0">
                        <p
                          className={`text-base font-bold ${
                            worst.change24h >= 0 ? 'text-amber-300' : 'text-red-400'
                          }`}
                        >
                          {formatSignedPct(worst.change24h)}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          ${worst.valueUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between font-mono text-[11px] text-slate-400 tabular-nums">
                        <span>Price {formatPrice(worst.priceUsd)}</span>
                        <span>Weight {weightPct.toFixed(1)}% of SPL tokens</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-red-500 transition-all"
                          style={{
                            width: `${Math.max(10, Math.min(100, perfBasis === 'change24h' ? Math.abs(worst.change24h) * 2.5 : weightPct))}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                      <span className="text-slate-400">
                        {isSelected ? 'Highlighted in table ✓' : 'Click to highlight in table'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {(() => {
                          const worstChain = worst.chainId || session.walletChain;
                          const worstDex = getChainDexLabel(worstChain, worst.mint);
                          return (
                            <>
                              <a
                                href={buildChainDexTradeUrl({ action: 'buy', mint: worst.mint, chainId: worstChain })}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title={`Open ${worstDex} to buy ${worst.symbol}`}
                                className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 font-medium text-emerald-300 hover:bg-emerald-500/25"
                              >
                                <span>Buy {worstDex === 'Jupiter' ? 'Jup' : 'Pump'}</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                              <a
                                href={buildChainDexTradeUrl({ action: 'sell', mint: worst.mint, chainId: worstChain })}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title={`Open ${worstDex} to sell ${worst.symbol}`}
                                className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-2 py-1 font-medium text-red-300 hover:bg-red-500/25"
                              >
                                <span>Sell {worstDex === 'Jupiter' ? 'Jup' : 'Pump'}</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                              <a
                                href={buildPumpFunTradeUrl(worst.mint, worstChain)}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title="Trade this token directly on Pump.fun"
                                className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 font-medium text-cyan-200 hover:bg-cyan-500/20"
                              >
                                <span>Pump.fun</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            </>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInspectMint(worst.mint);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 font-medium text-slate-200 hover:border-red-500/50 hover:text-red-300"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>Evaluate</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })() : (
                <div className="flex items-center justify-center rounded-lg border border-slate-800 bg-[#090D16] p-4 text-xs text-slate-400">
                  Only 1 active priced SPL token exists in this portfolio right now.
                </div>
              )}
            </div>

            {/* Interactive Relative Performance Spectrum Bar */}
            {portfolioPerformance.rankedTokens.length > 1 && (
              <div className="rounded-lg border border-slate-800/80 bg-[#090D16] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>All Portfolio Tokens Performance Spectrum (Best &rarr; Worst)</span>
                  {highlightedMint && (
                    <button
                      type="button"
                      onClick={() => setHighlightedMint(null)}
                      className="text-sky-400 hover:text-sky-300"
                    >
                      Reset Highlight
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  {portfolioPerformance.rankedTokens.slice(0, 6).map((tok, idx) => {
                    const isActive = highlightedMint === tok.mint;
                    const isBest = idx === 0;
                    const isWorst = idx === portfolioPerformance.rankedTokens.length - 1;
                    return (
                      <button
                        key={`${tok.chainId || 'chain'}-${tok.mint.toLowerCase()}-${idx}`}
                        type="button"
                        onClick={() => handleFocusTokenInTable(tok.mint)}
                        className={`rounded-md border px-2.5 py-2 text-left transition-colors ${
                          isActive
                            ? 'border-sky-400 bg-sky-500/15'
                            : isBest
                            ? 'border-emerald-500/40 bg-emerald-500/5 hover:border-emerald-400'
                            : isWorst
                            ? 'border-red-500/40 bg-red-500/5 hover:border-red-400'
                            : 'border-slate-800 bg-[#0F1623] hover:border-slate-600'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-xs font-mono tabular-nums">
                          <span className="font-semibold text-slate-100 truncate">{tok.symbol}</span>
                          <span className={tok.change24h >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                            {formatSignedPct(tok.change24h)}
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                          ${tok.valueUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Weekly Historical PNL Bar Chart (Recharts) */}
      <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-emerald-400" />
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Weekly PNL Chart (On-Chain Transaction History)
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Net SOL inflow vs outflow &amp; historical swaps from verified Solana transactions per week
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
              <button
                type="button"
                onClick={() => setPnlUnit('usd')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  pnlUnit === 'usd' ? 'bg-slate-800 text-slate-50' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                USD ($)
              </button>
              <button
                type="button"
                onClick={() => setPnlUnit('sol')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  pnlUnit === 'sol' ? 'bg-slate-800 text-slate-50' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                SOL
              </button>
            </div>

            <button
              type="button"
              onClick={handleExportBookkeepingCsv}
              disabled={weeklyPnl.length === 0 && walletTransactions.length === 0}
              title="Export combined weekly PNL & transaction history to CSV for bookkeeping"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadTransactionsReport}
              disabled={walletTransactions.length === 0}
              title="Download detailed transaction report formatted for Excel analysis"
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Download Report ({walletTransactions.length})</span>
            </button>

            <button
              type="button"
              onClick={onRefreshTransactions}
              disabled={txLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${txLoading ? 'animate-spin' : ''}`} />
              <span>Recalculate PNL</span>
            </button>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-800/90 bg-[#090D16] px-4 py-3">
            <p className="text-[11px] text-slate-400">Total Period Net PNL</p>
            <div className="mt-1 flex items-center gap-1.5">
              {pnlStats.totalUsd >= 0 ? (
                <TrendingUp className="h-4 w-4 text-emerald-400 shrink-0" />
              ) : (
                <TrendingDown className="h-4 w-4 text-red-400 shrink-0" />
              )}
              <span
                className={`font-mono text-lg font-bold tabular-nums ${
                  pnlStats.totalUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {pnlUnit === 'usd'
                  ? formatSignedUsd(pnlStats.totalUsd)
                  : formatSignedSol(pnlStats.totalSol)}
              </span>
            </div>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
              {pnlUnit === 'usd'
                ? formatSignedSol(pnlStats.totalSol)
                : formatSignedUsd(pnlStats.totalUsd)}{' '}
              · {pnlStats.positiveWeeks}/{weeklyPnl.length} profitable weeks
            </p>
          </div>

          <div className="rounded-lg border border-slate-800/90 bg-[#090D16] px-4 py-3">
            <p className="text-[11px] text-slate-400">Best Week</p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-100 tabular-nums">
              {pnlStats.bestWeek
                ? pnlUnit === 'usd'
                  ? formatSignedUsd(pnlStats.bestWeek.realizedPnlUsd)
                  : formatSignedSol(pnlStats.bestWeek.realizedPnlSol)
                : '—'}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
              {pnlStats.bestWeek
                ? `Week ${pnlStats.bestWeek.weekLabel} (${pnlStats.bestWeek.txCount} tx)`
                : 'Awaiting historical data'}
            </p>
          </div>

          <div className="rounded-lg border border-slate-800/90 bg-[#090D16] px-4 py-3">
            <p className="text-[11px] text-slate-400">Activity &amp; Network Gas Fees</p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-100 tabular-nums">
              {pnlStats.totalSwaps} Swaps / {pnlStats.totalTx} Tx
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
              Total Fee: {pnlStats.totalFeesSol.toFixed(5)} SOL
            </p>
          </div>
        </div>

        {txError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-200"
          >
            <span>{txError}</span>
            <button
              type="button"
              onClick={onRefreshTransactions}
              className="rounded border border-red-400/40 px-2.5 py-1 font-medium text-red-100 hover:bg-red-500/20"
            >
              Retry
            </button>
          </div>
        )}

        {/* Chart Area */}
        {txLoading && weeklyPnl.length === 0 ? (
          <div className="h-[260px] w-full rounded-lg border border-slate-800/80 bg-[#090D16] p-4 flex items-end gap-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="flex-1 rounded-t bg-slate-800/50 animate-pulse"
                style={{ height: `${35 + ((idx * 19) % 55)}%` }}
              />
            ))}
          </div>
        ) : weeklyPnl.length === 0 ? (
          <div className="rounded-lg border border-slate-800/80 bg-[#090D16] px-5 py-12 text-center text-xs text-slate-400">
            No historical swap/transfer transactions found in this wallet&apos;s history to build a weekly PNL chart.
          </div>
        ) : (
          <div className="h-[270px] w-full rounded-lg border border-slate-800/80 bg-[#090D16] pt-4 pr-3 pb-2 pl-1">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={50}>
              <BarChart data={weeklyPnl} margin={PNL_CHART_MARGIN}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis
                  dataKey="weekLabel"
                  stroke="#94a3b8"
                  tick={PNL_AXIS_TICK}
                  axisLine={PNL_X_AXIS_LINE}
                  tickLine={false}
                />
                <YAxis
                  stroke="#94a3b8"
                  tick={PNL_AXIS_TICK}
                  axisLine={false}
                  tickLine={false}
                  width={62}
                  tickFormatter={formatPnlYAxis}
                />
                <ReferenceLine y={0} stroke="#475569" strokeWidth={1} />
                <Tooltip cursor={PNL_TOOLTIP_CURSOR} content={renderWeeklyPnlTooltip} />
                <Bar
                  dataKey={pnlUnit === 'usd' ? 'realizedPnlUsd' : 'realizedPnlSol'}
                  radius={PNL_BAR_RADIUS}
                  maxBarSize={48}
                  isAnimationActive={false}
                >
                  {weeklyPnl.map((entry) => {
                    const val =
                      pnlUnit === 'usd' ? entry.realizedPnlUsd : entry.realizedPnlSol;
                    return (
                      <Cell
                        key={entry.weekKey}
                        fill={val >= 0 ? '#10b981' : '#ef4444'}
                        fillOpacity={0.9}
                      />
                    );
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* SPL Token Holdings Table */}
      <div className="rounded-xl border border-slate-800 bg-[#0F1623]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Altcoins &amp; {isEvmWallet ? 'Multi-Chain' : 'SPL'} Token Holdings in Wallet
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Solana coins route directly to Jupiter, while cross-chain tokens (Elysium, ETH, BNB, Base) route directly to Pump.fun
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
                <th className="py-2.5 pl-5 pr-2">Token</th>
                <th className="px-2 py-2.5 text-right">Balance</th>
                <th className="px-2 py-2.5 text-right">Price USD</th>
                <th className="px-2 py-2.5 text-right">Value USD</th>
                <th className="px-2 py-2.5 text-right">24h Change</th>
                <th className="px-2 py-2.5 text-right">Pool Liquidity</th>
                <th className="py-2.5 pl-2 pr-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {session.tokens.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-400">
                    No active SPL tokens with non-zero balance found at this wallet address.
                  </td>
                </tr>
              ) : (
                session.tokens.map((token, idx) => {
                  const isHighlighted = highlightedMint === token.mint;
                  const isBestPerformer = portfolioPerformance.bestToken?.mint === token.mint;
                  const isWorstPerformer = portfolioPerformance.worstToken?.mint === token.mint;
                  return (
                  <tr
                    key={`${token.chainId || 'chain'}-${token.mint.toLowerCase()}-${idx}`}
                    ref={(el) => {
                      holdingRowRefs.current[token.mint] = el;
                    }}
                    className={`h-11 transition-colors ${
                      isHighlighted
                        ? isWorstPerformer
                          ? 'bg-red-500/15 ring-1 ring-inset ring-red-400/50'
                          : 'bg-emerald-500/15 ring-1 ring-inset ring-emerald-400/50'
                        : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2 pl-5 pr-2">
                      <div className="flex items-center gap-2.5">
                        {token.logoUri ? (
                          <img
                            src={token.logoUri}
                            alt={token.symbol}
                            referrerPolicy="no-referrer"
                            className="h-6 w-6 shrink-0 rounded-full bg-slate-800 object-cover"
                          />
                        ) : (
                          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 font-mono text-[10px] font-semibold text-slate-300">
                            {token.symbol.slice(0, 2)}
                          </div>
                        )}
                        <div>
                          <p className="font-semibold text-slate-100">
                            {token.symbol}
                            {isBestPerformer && (
                              <span className="ml-2 font-mono text-[10px] font-semibold text-emerald-400">
                                Best
                              </span>
                            )}
                            {isWorstPerformer && (
                              <span className="ml-2 font-mono text-[10px] font-semibold text-red-400">
                                Worst
                              </span>
                            )}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {shortenAddress(token.mint, 4)}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-2 py-2 text-right font-mono text-slate-200 tabular-nums">
                      {token.amount.toLocaleString('en-US', {
                        maximumFractionDigits: token.amount >= 100 ? 2 : 4,
                      })}
                    </td>

                    <td className="px-2 py-2 text-right font-mono text-slate-300 tabular-nums">
                      {token.priceUsd > 0 ? formatPrice(token.priceUsd) : '—'}
                    </td>

                    <td className="px-2 py-2 text-right font-mono font-medium text-slate-100 tabular-nums">
                      {token.valueUsd > 0
                        ? `$${token.valueUsd.toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}`
                        : '—'}
                    </td>

                    <td
                      className={`px-2 py-2 text-right font-mono tabular-nums ${
                        token.change24h >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {token.priceUsd > 0 ? formatSignedPct(token.change24h) : '—'}
                    </td>

                    <td className="px-2 py-2 text-right font-mono text-slate-400 tabular-nums">
                      {token.liquidityUsd > 0 ? formatCompactUsd(token.liquidityUsd) : '—'}
                    </td>

                    <td className="py-2 pl-2 pr-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {(() => {
                          const tokenChain = token.chainId || session.walletChain;
                          const tokenDex = getChainDexLabel(tokenChain, token.mint);
                          return (
                            <>
                              <a
                                href={buildChainDexTradeUrl({ action: 'buy', mint: token.mint, chainId: tokenChain })}
                                target="_blank"
                                rel="noreferrer"
                                title={`Buy ${token.symbol} directly on ${tokenDex}`}
                                className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
                              >
                                <span>Buy</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                              <a
                                href={buildChainDexTradeUrl({ action: 'sell', mint: token.mint, chainId: tokenChain })}
                                target="_blank"
                                rel="noreferrer"
                                title={`Sell ${token.symbol} directly on ${tokenDex}`}
                                className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-2 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/20 transition-colors whitespace-nowrap"
                              >
                                <span>Sell</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                              <a
                                href={buildPumpFunTradeUrl(token.mint, tokenChain)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`Trade ${token.symbol} directly on Pump.fun`}
                                className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 transition-colors whitespace-nowrap"
                              >
                                <span>Pump</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            </>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() => onInspectMint(token.mint)}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 transition-colors whitespace-nowrap"
                        >
                          <Sparkles className="h-3 w-3" />
                          Analyze
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Portfolio & Watchlist Coin Recent Activities (Including Drops & Consolidation) */}
      <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4">
        <div className="border-b border-slate-800 pb-3">
          <h3 className="font-display text-sm font-semibold text-slate-100">
            Recent Portfolio &amp; Watchlist Coin Activities ({coinActivities.length})
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Displays the latest pool activity for coins in your portfolio or watchlist, including during pullbacks or consolidation
          </p>
        </div>

        {coinActivities.length === 0 ? (
          <p className="text-xs text-slate-400">
            No portfolio or watchlist coins with active DEX liquidity are indexed right now.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {coinActivities.map((act, idx) => (
              <div
                key={`${act.chainId || 'chain'}-${act.mint.toLowerCase()}-${idx}`}
                className="flex flex-col justify-between gap-2 rounded-lg border border-slate-800 bg-[#090D16] p-3.5 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-100">{act.symbol}</span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="font-mono text-[10px] font-semibold text-sky-400">
                        {act.source === 'both'
                          ? 'PORTFOLIO + WATCHLIST'
                          : act.source === 'portfolio'
                          ? 'PORTFOLIO'
                          : 'WATCHLIST'}
                      </span>
                    </div>
                    <p className="font-mono text-slate-200 tabular-nums mt-0.5">
                      {formatPrice(act.priceUsd)}{' '}
                      <span className={act.priceChange5m >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                        ({formatSignedPct(act.priceChange5m)} 5m)
                      </span>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onInspectMint(act.mint)}
                    className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 shrink-0"
                  >
                    Analyze
                  </button>
                </div>
                <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {act.activitySummary}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Collapsible Saved Wallets Registry Management */}
      <div className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Private Wallets on This Device ({savedWallets.length})
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Visible only to you on this device · Remains connected until you disconnect manually
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onRefreshSavedWallets && (
              <button
                type="button"
                disabled={savedWalletsRefreshing}
                onClick={() => {
                  setSavedWalletsRefreshing(true);
                  onRefreshSavedWallets();
                  window.setTimeout(() => setSavedWalletsRefreshing(false), 650);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090D16] px-2.5 py-1.5 text-xs text-slate-300 hover:text-white disabled:opacity-70"
              >
                <RefreshCw className={`h-3 w-3 ${savedWalletsRefreshing ? 'animate-spin' : ''}`} />
                <span>{savedWalletsRefreshing ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSavedWallets((prev) => !prev)}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              {showSavedWallets ? 'Hide List' : 'Manage Saved Wallets'}
            </button>
          </div>
        </div>

        {showSavedWallets && (
          <div className="space-y-2 border-t border-slate-800 pt-3">
            {savedWallets.length === 0 ? (
              <p className="text-xs text-slate-400">No other saved wallet records found.</p>
            ) : (
              savedWallets.map((rec) => {
                const isCurrent = rec.address === session.address;
                const isEditing = editingAddr === rec.address;
                return (
                  <div
                    key={rec.address}
                    className={`flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between ${
                      isCurrent
                        ? 'border-emerald-500/40 bg-emerald-500/5'
                        : 'border-slate-800 bg-[#090D16]'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={editingLabelVal}
                              onChange={(e) => setEditingLabelVal(e.target.value)}
                              placeholder="Wallet name..."
                              className="rounded border border-slate-700 bg-[#0F1623] px-2 py-0.5 text-xs text-slate-100"
                            />
                            <button
                              type="button"
                              disabled={savingRegistryBusy === rec.address}
                              onClick={async () => {
                                setSavingRegistryBusy(rec.address);
                                try {
                                  await updateSavedWalletLabel(rec.address, editingLabelVal.trim());
                                  onRefreshSavedWallets?.();
                                  setEditingAddr(null);
                                } finally {
                                  setSavingRegistryBusy(null);
                                }
                              }}
                              className="rounded bg-emerald-500 p-1 text-slate-950"
                            >
                              <Check className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingAddr(null)}
                              className="rounded border border-slate-700 p-1 text-slate-400"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <span className="font-semibold text-slate-100">
                              {rec.label || `Wallet ${rec.provider.toUpperCase()}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingAddr(rec.address);
                                setEditingLabelVal(rec.label ?? '');
                              }}
                              className="text-slate-500 hover:text-slate-200"
                              aria-label={`Edit label ${rec.address}`}
                            >
                              <Edit3 className="h-3 w-3" />
                            </button>
                          </>
                        )}
                        {isCurrent && (
                          <span className="font-mono text-[10px] font-semibold text-emerald-400">
                            (Active)
                          </span>
                        )}
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                            getPumpFunChainMeta(rec.walletChain, rec.address).badgeClass
                          }`}
                        >
                          {getPumpFunChainMeta(rec.walletChain, rec.address).shortLabel}
                        </span>
                        {rec.onChainVerified ? (
                          <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                            On-Chain Verified
                          </span>
                        ) : (
                          <span className="rounded border border-slate-700 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                            {rec.authMethod === 'ed25519_sig'
                              ? 'Ed25519'
                              : rec.authMethod === 'evm_typed_data_v4'
                              ? 'EIP-712'
                              : rec.authMethod === 'evm_personal_sign'
                              ? 'EVM Signed'
                              : 'Read-Only'}
                          </span>
                        )}
                      </div>
                      <p className="font-mono text-[11px] text-slate-300 break-all">{rec.address}</p>
                      <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                        Login {rec.loginCount}x · Last seen {new Date(rec.lastLoginAt).toLocaleString('en-US')}
                      </p>
                    </div>
                    {!isCurrent && (
                      <button
                        type="button"
                        disabled={savingRegistryBusy === rec.address}
                        onClick={async () => {
                          setSavingRegistryBusy(rec.address);
                          try {
                            await deleteSavedWalletRecord(rec.address);
                            onRefreshSavedWallets?.();
                          } finally {
                            setSavingRegistryBusy(null);
                          }
                        }}
                        aria-label={`Delete saved wallet ${rec.address}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-xs text-red-300 hover:bg-red-500/20 shrink-0"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
};
