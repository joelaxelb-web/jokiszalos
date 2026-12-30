import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  BellOff,
  CheckCheck,
  Download,
  ExternalLink,
  EyeOff,
  Flame,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AlertRuleConfig,
  CustomPriceAlertTarget,
  DismissedEntryCoin,
  NotificationFrequencyMode,
  TelegramDetectedChat,
  TelegramStatusResponse,
  VolumeAlertEvent,
  WalletTxHistoryItem,
} from '../types/solana';
import {
  buildChainExplorerAccountUrl,
  formatCompactUsd,
  formatPrice,
  formatSignedPct,
  getPumpFunChainMeta,
  shortenAddress,
} from '../utils/solanaWallet';
import { downloadCsvFile } from '../utils/csvExport';
import { LockoutSimulationPanel } from './LockoutSimulationPanel';
import { CalibrationMetricsCard } from './CalibrationMetricsCard';
import { BaitRiskCard } from './BaitRiskCard';
import { CalibrationSummary } from './CalibrationSummary';

interface VolumeAlertsViewProps {
  config: AlertRuleConfig;
  alerts: VolumeAlertEvent[];
  walletAddress?: string;
  walletTransactions: WalletTxHistoryItem[];
  txLoading: boolean;
  txError: string | null;
  browserPermission: NotificationPermission | 'unsupported';
  customPriceAlerts: Record<string, CustomPriceAlertTarget>;
  telegramStatus: TelegramStatusResponse | null;
  telegramLoading: boolean;
  onUpdateConfig: (next: AlertRuleConfig) => void;
  onRequestBrowserPermission: () => Promise<void>;
  onMarkAllRead: () => void;
  onClearAlerts: () => void;
  onTriggerTestAlert: () => void;
  onInspectMint: (mint: string) => void;
  onRefreshTransactions: () => void;
  onSaveTelegramSettings: (payload: {
    chatId: string;
    enabled: boolean;
    notifyVolumeSpike: boolean;
    notifyPriceTarget: boolean;
    notifyWhaleRepeat: boolean;
    notifyFollowedWhales: boolean;
    notifyWatchlistPortfolio: boolean;
    notifySwingFibOversold?: boolean;
    enabledChains?: string[];
  }) => Promise<void>;
  onDetectTelegramChats: () => Promise<TelegramDetectedChat[]>;
  onTestTelegramPush: (chatId: string) => Promise<void>;
  onRefreshTelegramStatus: () => Promise<void>;
  onRemovePriceAlert: (mint: string) => void;
  onInspectSwing?: (symbol: string) => void;
  dismissedEntryCoins?: DismissedEntryCoin[];
  onRestoreDismissedCoin?: (mint: string) => void;
  onClearDismissedCoins?: () => void;
}

type HistoryTab = 'alerts' | 'transactions' | 'telegram';
type AlertModeFilter = 'all' | 'daily' | 'swing';
type CsvExportScope = 'all' | 'alerts' | 'transactions';

export const VolumeAlertsView: React.FC<VolumeAlertsViewProps> = ({
  config,
  alerts,
  walletAddress,
  walletTransactions,
  txLoading,
  txError,
  browserPermission,
  customPriceAlerts,
  telegramStatus,
  telegramLoading,
  onUpdateConfig,
  onRequestBrowserPermission,
  onMarkAllRead,
  onClearAlerts,
  onTriggerTestAlert,
  onInspectMint,
  onRefreshTransactions,
  onSaveTelegramSettings,
  onDetectTelegramChats,
  onTestTelegramPush,
  onRefreshTelegramStatus,
  onRemovePriceAlert,
  onInspectSwing,
  dismissedEntryCoins = [],
  onRestoreDismissedCoin,
  onClearDismissedCoins,
}) => {
  const [historyTab, setHistoryTab] = useState<HistoryTab>('alerts');
  const [alertModeFilter, setAlertModeFilter] = useState<AlertModeFilter>('all');
  const [exportScope, setExportScope] = useState<CsvExportScope>('all');

  const [tgChatId, setTgChatId] = useState<string>(telegramStatus?.subscription.chatId ?? '');
  const [tgEnabled, setTgEnabled] = useState<boolean>(telegramStatus?.subscription.enabled ?? false);
  const [tgVolSpike, setTgVolSpike] = useState<boolean>(
    telegramStatus?.subscription.notifyVolumeSpike ?? true
  );
  const [tgPriceTarget, setTgPriceTarget] = useState<boolean>(
    telegramStatus?.subscription.notifyPriceTarget ?? true
  );
  const [tgWhaleRepeat, setTgWhaleRepeat] = useState<boolean>(
    telegramStatus?.subscription.notifyWhaleRepeat ?? true
  );
  const [tgFollowedWhales, setTgFollowedWhales] = useState<boolean>(
    telegramStatus?.subscription.notifyFollowedWhales ?? true
  );
  const [tgWatchlistPortfolio, setTgWatchlistPortfolio] = useState<boolean>(
    telegramStatus?.subscription.notifyWatchlistPortfolio ?? true
  );
  const [tgSwingFibOversold, setTgSwingFibOversold] = useState<boolean>(
    telegramStatus?.subscription.notifySwingFibOversold ?? false
  );
  const ALL_TG_CHAINS = ['solana', 'base', 'bsc', 'ethereum'] as const;
  const [tgEnabledChains, setTgEnabledChains] = useState<string[]>(
    telegramStatus?.subscription.enabledChains && telegramStatus.subscription.enabledChains.length > 0
      ? telegramStatus.subscription.enabledChains
      : [...ALL_TG_CHAINS]
  );
  const [tgSaving, setTgSaving] = useState(false);
  const [tgTesting, setTgTesting] = useState(false);
  const [tgDetecting, setTgDetecting] = useState(false);
  const [detectedChats, setDetectedChats] = useState<TelegramDetectedChat[]>([]);
  const [tgFeedback, setTgFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!telegramStatus?.subscription) return;
    setTgChatId((prev) => (prev === '' ? telegramStatus.subscription.chatId : prev));
    setTgEnabled(telegramStatus.subscription.enabled);
    setTgVolSpike(telegramStatus.subscription.notifyVolumeSpike);
    setTgPriceTarget(telegramStatus.subscription.notifyPriceTarget);
    setTgWhaleRepeat(telegramStatus.subscription.notifyWhaleRepeat);
    setTgFollowedWhales(telegramStatus.subscription.notifyFollowedWhales ?? true);
    setTgWatchlistPortfolio(telegramStatus.subscription.notifyWatchlistPortfolio ?? true);
    setTgSwingFibOversold(telegramStatus.subscription.notifySwingFibOversold ?? false);
    if (
      Array.isArray(telegramStatus.subscription.enabledChains) &&
      telegramStatus.subscription.enabledChains.length > 0
    ) {
      setTgEnabledChains(telegramStatus.subscription.enabledChains);
    }
  }, [telegramStatus]);

  const toggleTgChain = (chainId: string) => {
    setTgEnabledChains((prev) => {
      if (prev.includes(chainId)) {
        if (prev.length <= 1) return prev; // Keep at least 1 chain enabled
        return prev.filter((c) => c !== chainId);
      }
      return [...prev, chainId];
    });
  };

  const priceTargetsList = useMemo(
    () =>
      Object.values(customPriceAlerts).sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      ),
    [customPriceAlerts]
  );

  const telegramLogs = telegramStatus?.subscription.deliveryLogs ?? [];

  const handleSaveTelegram = async (overrideEnabled?: boolean) => {
    const nextEnabled = typeof overrideEnabled === 'boolean' ? overrideEnabled : tgEnabled;
    setTgSaving(true);
    setTgFeedback(null);
    try {
      await onSaveTelegramSettings({
        chatId: tgChatId.trim(),
        enabled: nextEnabled,
        notifyVolumeSpike: tgVolSpike,
        notifyPriceTarget: tgPriceTarget,
        notifyWhaleRepeat: tgWhaleRepeat,
        notifyFollowedWhales: tgFollowedWhales,
        notifyWatchlistPortfolio: tgWatchlistPortfolio,
        notifySwingFibOversold: tgSwingFibOversold,
        enabledChains: tgEnabledChains,
      });
      setTgEnabled(nextEnabled);
      setTgFeedback({
        type: 'ok',
        text: nextEnabled
          ? '24/7 Telegram push configuration saved & active on server.'
          : 'Telegram configuration saved (status paused).',
      });
    } catch (err) {
      setTgFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save Telegram settings.',
      });
    } finally {
      setTgSaving(false);
    }
  };

  const handleDetectChats = async () => {
    setTgDetecting(true);
    setTgFeedback(null);
    try {
      const chats = await onDetectTelegramChats();
      setDetectedChats(chats);
      if (chats.length > 0 && !tgChatId.trim()) {
        setTgChatId(chats[0].chatId);
      }
      setTgFeedback({
        type: 'ok',
        text: `${chats.length} chat(s) found. Select a chat to fill the Chat ID.`,
      });
    } catch (err) {
      setTgFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to detect Telegram Chat ID.',
      });
    } finally {
      setTgDetecting(false);
    }
  };

  const handleSendTelegramTest = async () => {
    if (!tgChatId.trim()) {
      setTgFeedback({
        type: 'err',
        text: 'Enter a Chat ID or click Detect Chat ID first.',
      });
      return;
    }
    setTgTesting(true);
    setTgFeedback(null);
    try {
      await onSaveTelegramSettings({
        chatId: tgChatId.trim(),
        enabled: tgEnabled,
        notifyVolumeSpike: tgVolSpike,
        notifyPriceTarget: tgPriceTarget,
        notifyWhaleRepeat: tgWhaleRepeat,
        notifyFollowedWhales: tgFollowedWhales,
        notifyWatchlistPortfolio: tgWatchlistPortfolio,
        notifySwingFibOversold: tgSwingFibOversold,
        enabledChains: tgEnabledChains,
      });
      await onTestTelegramPush(tgChatId.trim());
      setTgFeedback({
        type: 'ok',
        text: `Test message sent to Chat ID ${tgChatId.trim()}. Check your Telegram app.`,
      });
    } catch (err) {
      setTgFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to send Telegram test push.',
      });
    } finally {
      setTgTesting(false);
    }
  };

  const alertsLast24h = useMemo(() => {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    return alerts.filter((a) => {
      const ts = Date.parse(a.timestamp);
      return Number.isFinite(ts) && ts >= cutoff;
    });
  }, [alerts]);

  const dailyAlertsCount = useMemo(
    () => alerts.filter((a) => a.alertKind !== 'swing_fib_oversold').length,
    [alerts]
  );

  const swingAlertsCount = useMemo(
    () => alerts.filter((a) => a.alertKind === 'swing_fib_oversold').length,
    [alerts]
  );

  const displayedAlerts = useMemo(() => {
    if (alertModeFilter === 'swing') {
      return alerts.filter((a) => a.alertKind === 'swing_fib_oversold');
    }
    if (alertModeFilter === 'daily') {
      return alerts.filter((a) => a.alertKind !== 'swing_fib_oversold');
    }
    return alerts;
  }, [alerts, alertModeFilter]);

  const canExport = useMemo(() => {
    if (exportScope === 'alerts') return alerts.length > 0;
    if (exportScope === 'transactions') return walletTransactions.length > 0;
    return alerts.length > 0 || walletTransactions.length > 0;
  }, [exportScope, alerts.length, walletTransactions.length]);

  const mapAlertRecordType = (kind?: VolumeAlertEvent['alertKind']) => {
    if (kind === 'swing_fib_oversold') return 'SWING_FIB_0618_0786_OVERSOLD';
    if (kind === 'early_whale_entry') return 'EARLY_WHALE_ENTRY_SUB50K';
    if (kind === 'whale_early_safe') return 'WHALE_ACTIVITY_EARLY_SAFE';
    if (kind === 'whale_repeat_buy') return 'WHALE_ACTIVITY_REPEAT_BUY';
    if (kind === 'copy_trade_signal') return 'WHALE_ACTIVITY_COPY_TRADE';
    if (kind === 'followed_whale_activity') return 'WHALE_ACTIVITY_WALLET_FOLLOW';
    if (kind === 'watchlist_activity') return 'WATCHLIST_COIN_ACTIVITY';
    if (kind === 'portfolio_activity') return 'PORTFOLIO_COIN_ACTIVITY';
    if (kind === 'price_target') return 'MARKET_ALERT_PRICE_TARGET';
    return 'MARKET_ALERT_VOLUME_SPIKE';
  };

  const handleExportLast24hData = () => {
    if (alertsLast24h.length === 0) return;
    const header = [
      'Time_ISO',
      'Chain',
      'Notification_Type',
      'Symbol',
      'Coin_Or_Wallet_Name',
      'Mint_Address',
      'Price_USD',
      'Change_5m_Pct',
      'Volume_5m_USD',
      'Spike_Multiplier',
      'Buy_Ratio_Pct',
      'Notes_Detail',
      'Explorer_URL',
    ];
    const rows = alertsLast24h.map((a) => [
      a.timestamp,
      getPumpFunChainMeta(a.chainId, a.mint).shortLabel,
      mapAlertRecordType(a.alertKind),
      a.symbol,
      a.name,
      a.mint,
      a.priceUsd ? a.priceUsd.toString() : '',
      a.priceChange5m ? a.priceChange5m.toFixed(2) : '0',
      a.volume5m ? a.volume5m.toFixed(2) : '0',
      a.spikeMultiplier ? a.spikeMultiplier.toFixed(2) : '',
      a.buyRatio ? a.buyRatio.toFixed(1) : '',
      a.note ?? `5m Delta ${a.priceChange5m.toFixed(2)}%`,
      buildChainExplorerAccountUrl(a.mint, a.chainId),
    ]);

    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadCsvFile(`quenvora-alerts-24h-${dateStamp}.csv`, header, rows);
  };

  const runCsvExportByScope = (scope: CsvExportScope) => {
    const header = [
      'Record_Type',
      'Chain',
      'Timestamp_ISO',
      'Symbol_Or_TxType',
      'Mint_Or_Signature',
      'DEX_Or_Status',
      'Price_USD',
      'Volume5m_USD_Or_SOL_Delta',
      'Spike_Multiplier',
      'Buy_Ratio_Pct',
      'Fee_SOL',
      'Notes',
      'Explorer_URL',
    ];

    const rows: (string | number)[][] = [];

    if (scope === 'all' || scope === 'transactions') {
      for (const tx of walletTransactions) {
        rows.push([
          'WALLET_TRANSACTION',
          'SOL',
          tx.timestamp,
          tx.txType,
          tx.signature,
          tx.status,
          '',
          tx.solDelta.toFixed(6),
          '',
          '',
          tx.feeSol.toFixed(6),
          `Slot ${tx.slot}${walletAddress ? ` · Wallet ${walletAddress}` : ''}`,
          tx.explorerUrl,
        ]);
      }
    }

    if (scope === 'all' || scope === 'alerts') {
      for (const a of alerts) {
        rows.push([
          mapAlertRecordType(a.alertKind),
          getPumpFunChainMeta(a.chainId, a.mint).shortLabel,
          a.timestamp,
          `${a.symbol} (${a.name})`,
          a.mint,
          a.dexId,
          a.priceUsd ? a.priceUsd.toString() : '',
          a.volume5m ? a.volume5m.toFixed(2) : '0',
          a.spikeMultiplier ? a.spikeMultiplier.toFixed(2) : '',
          a.buyRatio ? a.buyRatio.toFixed(1) : '',
          '',
          a.note ?? (a.isTest ? 'Test Alert' : `5m Delta ${a.priceChange5m.toFixed(2)}%`),
          buildChainExplorerAccountUrl(a.mint, a.chainId),
        ]);
      }
    }

    if (rows.length === 0) return;

    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadCsvFile(`quenvora-${scope}-${dateStamp}.csv`, header, rows);
  };

  const handleDownloadCsv = () => runCsvExportByScope(exportScope);

  return (
    <div className="space-y-6">
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
      {/* Left: Rule Configuration */}
      <div className="lg:col-span-5 min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-semibold text-slate-100">
              Volume Spike &amp; Whale Detection Rules
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Automated alerts for volume spikes &amp; strong track-record whales repeatedly buying
            </p>
          </div>
          <button
            type="button"
            onClick={() => onUpdateConfig({ ...config, enabled: !config.enabled })}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-center text-xs font-semibold transition-colors leading-tight ${
              config.enabled
                ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                : 'border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {config.enabled ? <Bell className="h-3.5 w-3.5 shrink-0" /> : <BellOff className="h-3.5 w-3.5 shrink-0" />}
            <span>{config.enabled ? 'Active' : 'Disabled'}</span>
          </button>
        </div>

        {/* Multiplier Threshold */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">Spike Ratio Threshold (5m vs 1h Avg)</span>
            <span className="font-mono font-semibold text-amber-400 tabular-nums">
              &ge; {config.multiplierThreshold.toFixed(1)}x
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
            {[1.5, 2.0, 3.0, 5.0, 8.0].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => onUpdateConfig({ ...config, multiplierThreshold: val })}
                className={`min-h-[38px] sm:min-h-0 rounded-md py-1.5 font-mono text-xs font-medium transition-colors ${
                  config.multiplierThreshold === val
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                    : 'border border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                }`}
              >
                {val}x
              </button>
            ))}
          </div>
        </div>

        {/* Minimum Liquidity Filter */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">Minimum Pool Liquidity</span>
            <span className="font-mono text-slate-200 tabular-nums">
              {formatCompactUsd(config.minLiquidityUsd)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {[10000, 25000, 100000, 500000].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => onUpdateConfig({ ...config, minLiquidityUsd: val })}
                className={`min-h-[38px] sm:min-h-0 rounded-md py-1.5 font-mono text-xs font-medium transition-colors ${
                  config.minLiquidityUsd === val
                    ? 'bg-slate-800 text-slate-100 border border-slate-600'
                    : 'border border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                }`}
              >
                {formatCompactUsd(val)}
              </button>
            ))}
          </div>
        </div>

        {/* Frequency Anti-Spam Filter 24/7 */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-300">24/7 Notification Frequency (Anti-Spam)</span>
            <span className="font-mono text-[11px] text-emerald-400">
              {config.frequencyMode === 'vol_100k'
                ? 'Vol > $100K'
                : config.frequencyMode === 'whale_70'
                ? 'Whale Win-Rate > 70%'
                : 'All Spikes'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
            {(
              [
                { id: 'all', label: 'Every Spike' },
                { id: 'vol_100k', label: 'Vol > $100K USD' },
                { id: 'whale_70', label: 'Whale WR > 70%' },
              ] as Array<{ id: NotificationFrequencyMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdateConfig({ ...config, frequencyMode: opt.id })}
                className={`min-h-[38px] sm:min-h-0 rounded-md px-2 py-1.5 text-center text-xs sm:text-[11px] font-medium transition-colors leading-tight ${
                  config.frequencyMode === opt.id
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                    : 'border border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Profitability Threshold (Minimum Whale Win-Rate %) */}
        <div className="space-y-2.5 border-t border-slate-800/80 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="min-w-0 flex-1">
              <span className="font-medium text-slate-200 block">
                Profitability Threshold (Min Whale Win-Rate)
              </span>
              <span className="text-[11px] text-slate-500">
                Only send whale alerts when win rate exceeds this percentage (Web &amp; 24/7 Telegram)
              </span>
            </div>
            <span translate="no" className="notranslate font-mono font-semibold text-emerald-400 tabular-nums shrink-0">
              {(config.minWhaleWinRatePct ?? 0) > 0
                ? `> ${config.minWhaleWinRatePct}% WR`
                : 'All (0%)'}
            </span>
          </div>

          <input
            type="range"
            aria-label="Whale Win-Rate Profitability Threshold"
            min={0}
            max={90}
            step={5}
            value={config.minWhaleWinRatePct ?? 0}
            onChange={(e) =>
              onUpdateConfig({ ...config, minWhaleWinRatePct: Number(e.target.value) })
            }
            className="w-full accent-emerald-500 cursor-pointer"
          />

          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
            {[0, 60, 70, 80, 85].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => onUpdateConfig({ ...config, minWhaleWinRatePct: pct })}
                className={`min-h-[38px] sm:min-h-0 rounded-md py-1.5 font-mono text-xs sm:text-[11px] font-medium transition-colors tabular-nums ${
                  (config.minWhaleWinRatePct ?? 0) === pct
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                    : 'border border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                }`}
              >
                {pct === 0 ? 'All' : `>${pct}%`}
              </button>
            ))}
          </div>
        </div>

        {/* Minimum 5m Volume Filter */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-300">Minimum 5-Minute Volume</span>
            <span className="font-mono text-slate-200 tabular-nums">
              {formatCompactUsd(config.minVolume5mUsd)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {[1000, 5000, 25000, 100000].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => onUpdateConfig({ ...config, minVolume5mUsd: val })}
                className={`min-h-[38px] sm:min-h-0 rounded-md py-1.5 font-mono text-xs font-medium transition-colors ${
                  config.minVolume5mUsd === val
                    ? 'bg-slate-800 text-slate-100 border border-slate-600'
                    : 'border border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                }`}
              >
                {formatCompactUsd(val)}
              </button>
            ))}
          </div>
        </div>

        {/* Optimal Entry Timing Gate (Anti-Late / Anti-FOMO) */}
        <div className="space-y-2 border-t border-slate-800/80 pt-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
                <ShieldCheck className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                <span>Notify Only at Optimal Entry Timing</span>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">
                Blocks alerts when price is already late / Overbought (RSI &gt;70 or pump &gt;45%). Only fires signals near Oversold, Support/Demand, or EV+ Whale accumulation (Sell Dump warnings stay active).
              </p>
            </div>
            <button
              type="button"
              aria-pressed={config.onlyOptimalEntry !== false}
              onClick={() =>
                onUpdateConfig({
                  ...config,
                  onlyOptimalEntry: config.onlyOptimalEntry === false,
                })
              }
              className={`rounded-md border px-3 py-1 text-center text-xs font-semibold transition-colors leading-tight ${
                config.onlyOptimalEntry !== false
                  ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                  : 'border-slate-700 bg-slate-800 text-slate-400'
              }`}
            >
              {config.onlyOptimalEntry !== false ? 'Active (Anti-Late)' : 'All Signals'}
            </button>
          </div>
        </div>

        {/* Audio & Browser Notification Channels */}
        <div className="space-y-3 border-t border-slate-800 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-slate-200 min-w-0">
              {config.soundEnabled ? (
                <Volume2 className="h-4 w-4 text-emerald-400 shrink-0" />
              ) : (
                <VolumeX className="h-4 w-4 text-slate-500 shrink-0" />
              )}
              <span>Alert Sound (Audio Chime)</span>
            </div>
            <button
              type="button"
              onClick={() => onUpdateConfig({ ...config, soundEnabled: !config.soundEnabled })}
              className={`rounded-md border px-3 py-1 text-xs font-medium transition-colors shrink-0 ${
                config.soundEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-slate-800 text-slate-400'
              }`}
            >
              {config.soundEnabled ? 'On' : 'Off'}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs min-w-0 flex-1">
              <p className="text-slate-200">Desktop Browser Notifications</p>
              <p className="text-[11px] text-slate-500">
                Permission status:{' '}
                {browserPermission === 'granted'
                  ? 'Granted'
                  : browserPermission === 'denied'
                  ? 'Blocked by Browser'
                  : browserPermission === 'unsupported'
                  ? 'Not Supported'
                  : 'Not Requested'}
              </p>
            </div>
            {browserPermission === 'granted' ? (
              <button
                type="button"
                onClick={() =>
                  onUpdateConfig({
                    ...config,
                    browserNotifyEnabled: !config.browserNotifyEnabled,
                  })
                }
                className={`rounded-md border px-3 py-1 text-xs font-medium transition-colors leading-tight ${
                  config.browserNotifyEnabled
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {config.browserNotifyEnabled ? 'Active' : 'Paused'}
              </button>
            ) : browserPermission !== 'unsupported' ? (
              <button
                type="button"
                onClick={onRequestBrowserPermission}
                className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors leading-tight"
              >
                Allow Notifications
              </button>
            ) : null}
          </div>
        </div>

        <button
          type="button"
          onClick={onTriggerTestAlert}
          className="w-full rounded-lg border border-slate-700 bg-[#090D16] px-4 py-2 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white transition-colors"
        >
          Test Sound &amp; Notification Banner
        </button>

        {/* Telegram Bot 24/7 Push Integration */}
        <div className="space-y-3.5 border-t border-slate-800 pt-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Telegram Bot Push (24/7 Monitor)
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                {telegramStatus?.botConfigured
                  ? `Bot: ${telegramStatus.botUsername ? `@${telegramStatus.botUsername}` : 'Connected'} · Checks every ${telegramStatus.monitorIntervalSec}s`
                  : 'Bot: Server Telegram bot integration not configured'}
              </p>
            </div>
            <button
              type="button"
              disabled={tgSaving}
              onClick={() => void handleSaveTelegram(!tgEnabled)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-center text-xs font-semibold transition-colors leading-tight disabled:opacity-50 ${
                tgEnabled
                  ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                  : 'border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <Send className="h-3.5 w-3.5 shrink-0" />
              <span>{tgEnabled ? 'Push Active' : 'Disabled'}</span>
            </button>
          </div>

          {!telegramStatus?.botConfigured && (
            <p className="text-[11px] leading-relaxed text-amber-300/90">
              Server-side Telegram bot integration is not configured yet. Once active, send <span className="font-mono text-amber-200">/start</span> to your bot, then detect or enter your Chat ID below.
            </p>
          )}

          <div className="space-y-2">
            <label htmlFor="tg-chat-id" className="block text-xs font-medium text-slate-300">
              Telegram Chat ID or @channel
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="tg-chat-id"
                type="text"
                value={tgChatId}
                onChange={(e) => setTgChatId(e.target.value)}
                placeholder="Example: 123456789 or @your_channel"
                className="flex-1 rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleDetectChats()}
                disabled={tgDetecting}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Search className="h-3.5 w-3.5" />
                <span>{tgDetecting ? 'Searching...' : 'Detect Chat ID'}</span>
              </button>
            </div>

            {detectedChats.length > 0 && (
              <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-[#090D16]">
                {detectedChats.map((chat) => (
                  <button
                    key={chat.chatId}
                    type="button"
                    onClick={() => setTgChatId(chat.chatId)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-800/60 transition-colors"
                  >
                    <span className="text-slate-200 font-medium">
                      {chat.title}
                      {chat.username ? ` (@${chat.username})` : ''}
                    </span>
                    <span className="font-mono text-emerald-400 tabular-nums">{chat.chatId}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-300 min-w-0 flex-1">Send Volume Spike Alerts</span>
              <button
                type="button"
                onClick={() => setTgVolSpike((v) => !v)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors shrink-0 ${
                  tgVolSpike
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {tgVolSpike ? 'Active' : 'Off'}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-300 min-w-0 flex-1">
                Send Price Target Alerts ({priceTargetsList.length} coins)
              </span>
              <button
                type="button"
                onClick={() => setTgPriceTarget((v) => !v)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors shrink-0 ${
                  tgPriceTarget
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {tgPriceTarget ? 'Active' : 'Off'}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-300 min-w-0 flex-1">Send Repeat-Buying Profitable Whale Alerts</span>
              <button
                type="button"
                onClick={() => setTgWhaleRepeat((v) => !v)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors shrink-0 ${
                  tgWhaleRepeat
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {tgWhaleRepeat ? 'Active' : 'Off'}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-300 min-w-0 flex-1">Send Followed Whale Buy &amp; Sell Warnings</span>
              <button
                type="button"
                onClick={() => setTgFollowedWhales((v) => !v)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors shrink-0 ${
                  tgFollowedWhales
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {tgFollowedWhales ? 'Active' : 'Off'}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-300 min-w-0 flex-1">Send Watchlist &amp; Portfolio Coin Updates</span>
              <button
                type="button"
                onClick={() => setTgWatchlistPortfolio((v) => !v)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors shrink-0 ${
                  tgWatchlistPortfolio
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {tgWatchlistPortfolio ? 'Active' : 'Off'}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2">
              <span className="text-cyan-200 font-medium min-w-0 flex-1">
                Send Swing Trade Alerts (Fib 0.618–0.786 + Oversold)
              </span>
              <button
                type="button"
                onClick={() => setTgSwingFibOversold((v) => !v)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors shrink-0 ${
                  tgSwingFibOversold
                    ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {tgSwingFibOversold ? 'Active' : 'Off'}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2">
              <span className="text-slate-300 min-w-0">Alert Chains</span>
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                {([
                  { id: 'solana', label: 'SOL' },
                  { id: 'base', label: 'BASE' },
                  { id: 'bsc', label: 'BSC' },
                  { id: 'ethereum', label: 'ETH' },
                ] as const).map((ch) => {
                  const active = tgEnabledChains.includes(ch.id);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => toggleTgChain(ch.id)}
                      title={
                        active && tgEnabledChains.length <= 1
                          ? 'At least one chain must stay enabled'
                          : `Toggle Telegram alerts for ${ch.label}`
                      }
                      className={`rounded-md border px-2 py-1 font-semibold transition-colors ${
                        active
                          ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 bg-slate-800/70 text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      {ch.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleSaveTelegram()}
              disabled={tgSaving}
              className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-colors"
            >
              {tgSaving ? 'Saving...' : 'Save Settings'}
            </button>
            <button
              type="button"
              onClick={() => void handleSendTelegramTest()}
              disabled={tgTesting}
              className="rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-600 hover:text-white disabled:opacity-50 transition-colors"
            >
              {tgTesting ? 'Sending...' : 'Send Telegram Test'}
            </button>
          </div>

          {telegramStatus?.subscription.lastTickAt && (
            <p className="font-mono text-[11px] text-slate-500 tabular-nums">
              Last 24/7 server scan:{' '}
              {new Date(telegramStatus.subscription.lastTickAt).toLocaleTimeString('en-US')}
            </p>
          )}

          {tgFeedback && (
            <p
              role="status"
              className={`text-xs leading-relaxed ${
                tgFeedback.type === 'ok' ? 'text-emerald-300' : 'text-red-300'
              }`}
            >
              {tgFeedback.text}
            </p>
          )}
        </div>
      </div>

      {/* Right: Chronological Alert Logs, Wallet Tx History, Price Targets & Telegram Logs */}
      <div className="lg:col-span-7 min-w-0 overflow-hidden rounded-xl border border-slate-800 bg-[#0F1623]">
        <div className="space-y-3 border-b border-slate-800 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-base font-semibold text-slate-100">
                Notification Logs &amp; Transaction History (CSV Export)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Real-time &amp; 24/7 server monitor · {walletTransactions.length} wallet txs · {alerts.length} alert logs · {priceTargetsList.length} price targets
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
              <button
                type="button"
                onClick={handleExportLast24hData}
                disabled={alertsLast24h.length === 0}
                title="Download last 24h notification history as CSV"
                className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-center text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-40 transition-colors leading-tight"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>Export Data (24h · {alertsLast24h.length})</span>
              </button>

              <select
                aria-label="CSV export scope"
                value={exportScope}
                onChange={(e) => setExportScope(e.target.value as CsvExportScope)}
                className="max-w-full min-w-0 rounded-md border border-slate-700 bg-[#090D16] px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">All (Tx + Alerts)</option>
                <option value="alerts">Alert Logs Only</option>
                <option value="transactions">Wallet Tx History</option>
              </select>

              <button
                type="button"
                onClick={handleDownloadCsv}
                disabled={!canExport}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                Download CSV
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1">
              <button
                type="button"
                onClick={() => setHistoryTab('alerts')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  historyTab === 'alerts'
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Alert Logs ({alerts.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('telegram')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  historyTab === 'telegram'
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Targets &amp; Telegram Logs ({priceTargetsList.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('transactions')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  historyTab === 'transactions'
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Wallet Tx History ({walletTransactions.length})
              </button>
            </div>

            {historyTab === 'alerts' ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => runCsvExportByScope('alerts')}
                  disabled={alerts.length === 0}
                  title="Export all current alert logs to CSV"
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Alerts CSV ({alerts.length})
                </button>
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  disabled={alerts.length === 0}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark All Read
                </button>
                <button
                  type="button"
                  onClick={onClearAlerts}
                  disabled={alerts.length === 0}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-red-300 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
              </div>
            ) : historyTab === 'telegram' ? (
              <button
                type="button"
                onClick={() => void onRefreshTelegramStatus()}
                disabled={telegramLoading}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${telegramLoading ? 'animate-spin' : ''}`} />
                Refresh Bot Status
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => runCsvExportByScope('transactions')}
                  disabled={walletTransactions.length === 0}
                  title="Export current wallet transaction history to CSV"
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Tx CSV ({walletTransactions.length})
                </button>
                <button
                  type="button"
                  onClick={onRefreshTransactions}
                  disabled={txLoading}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${txLoading ? 'animate-spin' : ''}`} />
                  Refresh RPC Tx
                </button>
              </div>
            )}
          </div>
        </div>

        {historyTab === 'alerts' ? (
          <div className="divide-y divide-slate-800/80">
            {/* Sub-filter separating Daily 25-50% Trade vs Swing Trade Fib+Stoch */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#090D16]/60 px-5 py-2.5">
              <span className="text-[11px] font-medium text-slate-400">
                Filter Signal Source:
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAlertModeFilter('all')}
                  className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    alertModeFilter === 'all'
                      ? 'border-slate-600 bg-slate-800 text-slate-100'
                      : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  All ({alerts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAlertModeFilter('daily')}
                  className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    alertModeFilter === 'daily'
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                      : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Daily Trade 25–50% ({dailyAlertsCount})
                </button>
                <button
                  type="button"
                  onClick={() => setAlertModeFilter('swing')}
                  className={`rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    alertModeFilter === 'swing'
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Swing Trade Fib + Stoch ({swingAlertsCount})
                </button>
              </div>
            </div>

            {displayedAlerts.length === 0 ? (
              <div className="px-6 py-12 text-center space-y-2">
                <Flame className="mx-auto h-6 w-6 text-slate-500" />
                <p className="text-sm font-medium text-slate-300">
                  {alertModeFilter === 'swing'
                    ? 'No Swing Trade Signals Yet (Fib 0.618–0.786 + Oversold)'
                    : 'No Volume Spike or Repeat Whale Alerts Yet'}
                </p>
                <p className="mx-auto max-w-sm text-xs text-slate-500">
                  {alertModeFilter === 'swing'
                    ? 'Enable Swing Telegram Notifications in the Swing Trade tab to receive automated alerts when coins hit Fib 0.618–0.786 and Stochastic Oversold.'
                    : 'The system continuously monitors volume spikes and repeat accumulation by strong track-record whales on anti-rug verified coins.'}
                </p>
              </div>
            ) : (
              displayedAlerts.map((alert) => {
                const isSwingFibAlert = alert.alertKind === 'swing_fib_oversold';
                const isEarlyWhaleEntry = alert.alertKind === 'early_whale_entry';
                const isEarlySafeAlert = alert.alertKind === 'whale_early_safe';
                const isWhaleAlert = alert.alertKind === 'whale_repeat_buy';
                const isCopyTradeAlert = alert.alertKind === 'copy_trade_signal';
                const isPriceAlert = alert.alertKind === 'price_target';
                const isFollowedWhaleAlert = alert.alertKind === 'followed_whale_activity';
                const noteLower = (alert.note ?? '').toLowerCase();
                const isFollowedWhaleSell =
                  isFollowedWhaleAlert &&
                  (alert.tradeSide === 'sell' ||
                    noteLower.includes('sell') ||
                    noteLower.includes('jual koin') ||
                    noteLower.includes('jual'));
                const isFollowedWhaleBuy =
                  isFollowedWhaleAlert &&
                  !isFollowedWhaleSell &&
                  (alert.tradeSide === 'buy' || noteLower.includes('buy') || noteLower.includes('beli'));
                const isWatchlistAlert = alert.alertKind === 'watchlist_activity';
                const isPortfolioAlert = alert.alertKind === 'portfolio_activity';
                return (
                  <div
                    key={alert.id}
                    className={`flex flex-col gap-3 px-5 py-4 md:flex-row md:items-center md:justify-between ${
                      isFollowedWhaleSell
                        ? 'bg-red-500/10'
                        : isSwingFibAlert && !alert.read
                        ? 'bg-cyan-500/5'
                        : !alert.read
                        ? 'bg-amber-500/5'
                        : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {isSwingFibAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-cyan-300">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            [SWING TRADE · FIB 0.618–0.786 + OVERSOLD]
                          </span>
                        ) : isEarlyWhaleEntry ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-cyan-300">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            [Early Whale Entry &lt;$50K] Followed Whale Accumulation
                          </span>
                        ) : isEarlySafeAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-300">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            [Whale Early Entry] Anti-Dump New Coin
                          </span>
                        ) : isWhaleAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            [Whale Activity] Anti-Rug Repeat Buy
                          </span>
                        ) : isCopyTradeAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-300">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            [Whale Activity] Copy-Trading Signal
                          </span>
                        ) : isFollowedWhaleSell ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-400">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            [WHALE SELL WARNING] · Caution / Evaluate Exit
                          </span>
                        ) : isFollowedWhaleBuy ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                            <ArrowUpRight className="h-3.5 w-3.5" />
                            [Followed Whale BUY COIN]
                          </span>
                        ) : isFollowedWhaleAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-sky-400">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            [Whale Activity] Followed Wallet Activity
                          </span>
                        ) : isWatchlistAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
                            <Bell className="h-3.5 w-3.5" />
                            [Watchlist Coin] Activity Update
                          </span>
                        ) : isPortfolioAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-sky-300">
                            <Bell className="h-3.5 w-3.5" />
                            [Portfolio Coin] Price Move Update
                          </span>
                        ) : isPriceAlert ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-purple-300">
                            <Bell className="h-3.5 w-3.5" />
                            [Market Alert] Price Target Hit
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-400">
                            <Flame className="h-3.5 w-3.5" />
                            [Market Alert] {alert.spikeMultiplier.toFixed(1)}x Volume Spike
                          </span>
                        )}
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span className="font-semibold text-slate-100">
                          {alert.symbol} ({alert.name})
                        </span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span className="font-mono text-slate-400 tabular-nums">
                          {new Date(alert.timestamp).toLocaleTimeString('en-US')}
                        </span>
                        {alert.isTest && (
                          <>
                            <span className="text-slate-600" aria-hidden="true">·</span>
                            <span className="text-slate-400">Local Test</span>
                          </>
                        )}
                      </div>

                      {alert.note ? (
                        <p className="font-mono text-xs text-slate-300 tabular-nums">
                          {alert.note} · Price {formatPrice(alert.priceUsd)}
                        </p>
                      ) : (
                        <p className="font-mono text-xs text-slate-300 tabular-nums">
                          Vol 5m: {formatCompactUsd(alert.volume5m)} (5m avg:{' '}
                          {formatCompactUsd(alert.avg5mBaseline)}) · Price {formatPrice(alert.priceUsd)} (
                          <span className={alert.priceChange5m >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                            {formatSignedPct(alert.priceChange5m)} 5m
                          </span>
                          ) · Buy {alert.buyRatio.toFixed(0)}%
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        isSwingFibAlert && onInspectSwing
                          ? onInspectSwing(alert.symbol)
                          : onInspectMint(alert.mint)
                      }
                      className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0"
                    >
                      {isSwingFibAlert ? 'Open Swing Chart' : 'View Token'}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        ) : historyTab === 'telegram' ? (
          <div className="divide-y divide-slate-800/80">
            {/* Active Price Targets Synced to Server */}
            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                  Custom Price Targets (24/7 Server Monitored)
                </h4>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {priceTargetsList.length} active
                </span>
              </div>

              {priceTargetsList.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No custom price targets yet. Open any token chart and set an upper target (&ge;) or lower bound (&le;) for automatic 24/7 Telegram push alerts when triggered.
                </p>
              ) : (
                <div className="divide-y divide-slate-800/70 border border-slate-800 rounded-lg bg-[#090D16]">
                  {priceTargetsList.map((target, idx) => (
                    <div
                      key={`${target.mint.toLowerCase()}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-100">{target.symbol}</span>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="font-mono text-slate-500">{shortenAddress(target.mint, 4)}</span>
                        </div>
                        <p className="font-mono text-slate-300 tabular-nums">
                          {target.abovePrice ? `Upper Target >= ${formatPrice(target.abovePrice)}` : 'No Upper Target'}
                          {' · '}
                          {target.isRetestSupport && (target.retestSupportPrice ?? target.belowPrice)
                            ? `Re-test Support ~ ${formatPrice(
                                (target.retestSupportPrice ?? target.belowPrice) as number
                              )}`
                            : target.belowPrice
                            ? `Lower Bound <= ${formatPrice(target.belowPrice)}`
                            : 'No Lower Bound'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onInspectMint(target.mint)}
                          className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors"
                        >
                          View Token
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemovePriceAlert(target.mint)}
                          className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-400 hover:text-red-300 transition-colors"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Telegram Delivery Logs */}
            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                  Telegram Push Delivery History
                </h4>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {telegramLogs.length} recent logs
                </span>
              </div>

              {telegramLogs.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No Telegram delivery logs yet. Save your Chat ID and click Send Telegram Test to verify your bot connection.
                </p>
              ) : (
                <div className="divide-y divide-slate-800/70 border border-slate-800 rounded-lg bg-[#090D16]">
                  {telegramLogs.map((log) => (
                    <div key={log.id} className="px-4 py-3 space-y-1 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`font-semibold ${
                              log.status === 'sent' ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {log.status === 'sent' ? 'Sent' : 'Failed'}
                          </span>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="font-semibold text-slate-100">{log.symbol}</span>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="text-slate-400">
                            {log.kind === 'swing_fib_oversold'
                              ? '[Swing Trade] Fib 0.618–0.786 + Oversold'
                              : log.kind === 'volume_spike'
                              ? '[Market Alert] Volume Spike'
                              : log.kind === 'price_target'
                              ? '[Market Alert] Price Target'
                              : log.kind === 'early_whale_entry'
                              ? '[Early Whale Entry <$50K] Followed Whale Accumulation'
                              : log.kind === 'whale_early_safe'
                              ? '[Whale Early Entry] Anti-Dump New Coin'
                              : log.kind === 'whale_repeat_buy'
                              ? '[Whale Activity] Repeat Buy'
                              : log.kind === 'copy_trade_signal'
                              ? '[Whale Activity] Copy-Trade'
                              : log.kind === 'followed_whale_activity'
                              ? '[Whale Activity] Followed Wallet'
                              : log.kind === 'watchlist_activity'
                              ? '[Watchlist Coin] Update'
                              : log.kind === 'portfolio_activity'
                              ? '[Portfolio Coin] Update'
                              : 'Bot Connection Test'}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {new Date(log.sentAt).toLocaleString('en-US', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="font-mono text-slate-300 tabular-nums">{log.messagePreview}</p>
                      {log.error && <p className="text-[11px] text-red-300">{log.error}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            {txError ? (
              <div className="p-4 text-xs text-red-300">{txError}</div>
            ) : (
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
                    <th className="py-2.5 pl-5 pr-2">Time</th>
                    <th className="px-2 py-2.5">Type</th>
                    <th className="px-2 py-2.5">Signature</th>
                    <th className="px-2 py-2.5 text-right">SOL Delta</th>
                    <th className="px-2 py-2.5 text-right">Fee (SOL)</th>
                    <th className="px-2 py-2.5">Status</th>
                    <th className="py-2.5 pl-2 pr-5 text-right">Explorer</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-xs font-mono tabular-nums">
                  {txLoading && walletTransactions.length === 0 ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <tr key={i} className="h-10">
                        <td colSpan={7} className="px-5 py-2">
                          <div className="h-4 w-full rounded bg-slate-800/50" />
                        </td>
                      </tr>
                    ))
                  ) : walletTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-10 text-center font-sans text-xs text-slate-400">
                        {walletAddress
                          ? 'No on-chain transaction history found for this wallet yet.'
                          : 'Connect a wallet in the Portfolio tab to inspect your personal transaction history (Telegram alerts & scanners continue running 24/7 without login).'}
                      </td>
                    </tr>
                  ) : (
                    walletTransactions.map((tx) => (
                      <tr key={tx.signature} className="h-10 hover:bg-slate-800/30 transition-colors">
                        <td className="py-2 pl-5 pr-2 text-slate-400 whitespace-nowrap">
                          {new Date(tx.timestamp).toLocaleString('en-US', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                        <td className="px-2 py-2 font-sans text-slate-200 whitespace-nowrap">
                          {tx.txType}
                        </td>
                        <td className="px-2 py-2 text-slate-400 whitespace-nowrap">
                          {shortenAddress(tx.signature, 5)}
                        </td>
                        <td
                          className={`px-2 py-2 text-right font-semibold whitespace-nowrap ${
                            tx.solDelta > 0
                              ? 'text-emerald-400'
                              : tx.solDelta < 0
                              ? 'text-red-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {tx.solDelta > 0 ? '+' : ''}
                          {tx.solDelta.toFixed(4)}
                        </td>
                        <td className="px-2 py-2 text-right text-slate-400 whitespace-nowrap">
                          {tx.feeSol.toFixed(5)}
                        </td>
                        <td className="px-2 py-2 font-sans whitespace-nowrap">
                          <span
                            className={
                              tx.status === 'Success' ? 'text-emerald-400' : 'text-red-400'
                            }
                          >
                            {tx.status}
                          </span>
                        </td>
                        <td className="py-2 pl-2 pr-5 text-right whitespace-nowrap">
                          <a
                            href={tx.explorerUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-sans text-[11px] text-slate-400 hover:text-white"
                          >
                            <span>Solscan</span>
                            {tx.txType === 'DEX Swap' ? (
                              <ArrowUpRight className="h-3 w-3" />
                            ) : (
                              <ExternalLink className="h-3 w-3" />
                            )}
                          </a>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>

    {/* Profit Lockout & Single Stop-Loss Simulation Sandbox */}
    <LockoutSimulationPanel />

    {/* Read-Only Closed-Loop Calibration Metrics */}
    <CalibrationMetricsCard />

    {/* Deterministic Whale-to-Fib Exhaustion & Bait Detector */}
    <BaitRiskCard />

    {/* Read-Only Walk-Forward Out-of-Sample Evaluation */}
    <CalibrationSummary />

    {/* Hidden Coins Section */}
    <section
      aria-label="Hidden Coins"
      className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3.5">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <EyeOff className="h-4 w-4 text-amber-400 shrink-0" />
            <h3 className="font-display text-base font-semibold text-slate-100">
              Hidden Coins ({dismissedEntryCoins.length})
            </h3>
          </div>
          <p className="text-xs text-slate-400">
            Coins you have hidden from entry suggestions. Click Restore to bring them back to Market Scanner, Early Whale Entry, and Radar.
          </p>
        </div>

        {dismissedEntryCoins.length > 0 && onClearDismissedCoins && (
          <button
            type="button"
            onClick={onClearDismissedCoins}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-500/45 hover:text-amber-200 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            <span>Restore All</span>
          </button>
        )}
      </div>

      {dismissedEntryCoins.length === 0 ? (
        <p className="text-xs text-slate-500 py-2">
          No hidden coins yet. Click Dismiss (<span className="font-mono text-slate-300">×</span>) or <span className="text-slate-300 font-medium">Hide Token</span> on any coin card to add it here.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {dismissedEntryCoins.map((coin, idx) => (
            <div
              key={`${coin.mint.toLowerCase()}-${idx}`}
              className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#090D16] px-3.5 py-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="font-display text-xs font-bold text-slate-100 truncate">
                    {coin.symbol}
                  </span>
                  {coin.name && (
                    <span className="text-[11px] text-slate-400 truncate">
                      · {coin.name}
                    </span>
                  )}
                </div>
                <p className="font-mono text-[10px] text-slate-500 truncate">
                  {shortenAddress(coin.mint, 6)}
                </p>
                {coin.reason && (
                  <p className="text-[10px] text-slate-400 truncate">{coin.reason}</p>
                )}
              </div>

              {onRestoreDismissedCoin && (
                <button
                  type="button"
                  onClick={() => onRestoreDismissedCoin(coin.mint)}
                  title={`Restore ${coin.symbol} to entry suggestions`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3 w-3 shrink-0" />
                  <span>Restore</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
    </div>
  );
};
