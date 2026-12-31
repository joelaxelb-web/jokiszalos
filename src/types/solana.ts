export type WalletProviderType =
  | 'phantom'
  | 'solflare'
  | 'bitget'
  | 'metamask'
  | 'rabby'
  | 'okx'
  | 'coinbase'
  | 'trust'
  | 'backpack'
  | 'evm'
  | 'manual';

export interface WalletTokenHolding {
  chainId?: string;
  mint: string;
  symbol: string;
  name: string;
  amount: number;
  decimals: number;
  priceUsd: number;
  valueUsd: number;
  change24h: number;
  volume24h: number;
  liquidityUsd: number;
  logoUri?: string;
}

export interface WalletSession {
  address: string;
  provider: WalletProviderType;
  walletChain?: string;
  isEvm?: boolean;
  nativeSymbol?: string;
  nativeBalance?: number;
  nativePriceUsd?: number;
  nativeUsdValue?: number;
  verified: boolean;
  authMethod?: 'onchain_tx' | 'ed25519_sig' | 'evm_typed_data_v4' | 'evm_personal_sign' | 'manual';
  siwxVerified?: boolean;
  siwxStandard?: 'CAIP-122';
  onChainVerified?: boolean;
  onChainTxSignature?: string;
  signature?: string;
  verifiedAt?: string;
  lastActivityAt?: number;
  solBalance: number;
  solPriceUsd: number;
  solUsdValue: number;
  totalUsdValue: number;
  tokens: WalletTokenHolding[];
  rpcEndpoint?: string;
  fetchedAt?: string;
}

export interface SavedWalletLoginRecord {
  address: string;
  provider: WalletProviderType;
  walletChain?: string;
  authMethod: 'onchain_tx' | 'ed25519_sig' | 'evm_typed_data_v4' | 'evm_personal_sign' | 'manual';
  onChainVerified: boolean;
  onChainTxSignature?: string;
  offChainSignature?: string;
  label?: string;
  firstLoginAt: string;
  lastLoginAt: string;
  loginCount: number;
}

export interface MarketTokenAiTrend {
  label: 'Trending' | 'Overbought' | 'Oversold' | 'Neutral';
  confidencePct: number;
  socialBuzzScore1h: number;
  volumeVsSocialReason: string;
  engine: 'gemini-ai' | 'quantitative-social-engine';
  updatedAt: string;
}

export type SmartEntryConfluenceLabel =
  | 'Oversold + At Support/Demand'
  | 'Oversold'
  | 'At Support/Demand'
  | 'Overbought'
  | 'Trend Momentum'
  | 'Neutral';

export interface SmartTechnicalEntrySignal {
  rsi14: number;
  isOversold: boolean;
  isOverbought: boolean;
  touchedSupport: boolean;
  touchedDemand: boolean;
  atSupportDemand: boolean;
  supportPrice: number;
  resistancePrice: number;
  demandZoneLow: number;
  demandZoneHigh: number;
  distanceToSupportPct: number;
  recommendedEntryPrice: number;
  recommendedSlPrice: number;
  recommendedTp1Price: number;
  recommendedTp2Price: number;
  recommendedTp1Pct: number;
  recommendedTp2Pct: number;
  smartEntryScore: number;
  confluenceLabel: SmartEntryConfluenceLabel;
  entrySyaratAlasan: string;
  meetsSmartEntry: boolean;
  expectancy?: TradeExpectancyMetrics;
}

export interface TradeExpectancyMetrics {
  pw: number;
  pl: number;
  wPct: number;
  lPct: number;
  cPct: number;
  expectedPct: number;
  profitFactor: number;
  tpMinPct: number;
  tpMaxPct: number;
  tpOptimalPct: number;
  slPct: number;
  target25PriceUsd: number;
  target50PriceUsd: number;
  targetOptimalPriceUsd: number;
  stopLossPriceUsd: number;
  tradesForDaily25: number | null;
  projectedDaily2TradesPct: number;
  meetsDaily25Rule: boolean;
  evGrade: 'Strong EV (+25%/Day Ready)' | 'Positive EV' | 'Weak EV / Skip';
}

export interface AntiRugExecutiveSummary {
  mint: string;
  symbol: string;
  executiveSummary: string;
  verdictBadge: 'ENTRY READY (POSITIVE EV)' | 'WATCH CLOSELY' | 'AVOID / HIGH RISK';
  authorityVerdict: string;
  liquidityAndDevRisk: string;
  whaleAndFlowVerdict: string;
  actionableAdvice: string;
  model: string;
  analyzedAt: string;
  cached?: boolean;
}

export type PumpFunChainId =
  | 'all'
  | 'solana'
  | 'ethereum'
  | 'base'
  | 'bsc'
  | 'elysium'
  | 'hyperevm'
  | 'arbitrum'
  | 'polygon'
  | 'avalanche'
  | 'optimism'
  | 'sui'
  | 'ton'
  | 'unichain'
  | 'berachain'
  | 'sonic'
  | 'abstract'
  | 'monad'
  | 'cronos'
  | 'linea'
  | 'blast'
  | 'pulsechain'
  | 'arc'
  | 'ink'
  | (string & {});

export interface SolanaTokenMarket {
  chainId?: string;
  mint: string;
  pairAddress: string;
  dexId: string;
  symbol: string;
  name: string;
  logoUri?: string;
  priceUsd: number;
  priceChange5m: number;
  priceChange1h: number;
  priceChange6h: number;
  priceChange24h: number;
  volume5m: number;
  volume1h: number;
  volume6h: number;
  volume24h: number;
  liquidityUsd: number;
  fdv: number;
  marketCap: number;
  txns5mBuys: number;
  txns5mSells: number;
  txns1hBuys: number;
  txns1hSells: number;
  buyRatio1h: number;
  volumeSpikeRatio: number;
  isVolumeSpike: boolean;
  pairCreatedAt?: number;
  url: string;
  priceHistory: number[];
  aiTrend?: MarketTokenAiTrend;
  smartEntrySignal?: SmartTechnicalEntrySignal;
  safetyScore?: number;
  riskLevel?: 'Low' | 'Medium' | 'High';
  riskReasons?: string[];
}

export type NotificationFrequencyMode = 'all' | 'vol_100k' | 'whale_70';

export interface VolumeAlertEvent {
  id: string;
  chainId?: string;
  mint: string;
  symbol: string;
  name: string;
  dexId: string;
  priceUsd: number;
  priceChange5m: number;
  volume5m: number;
  avg5mBaseline: number;
  spikeMultiplier: number;
  buyRatio: number;
  timestamp: string;
  read: boolean;
  isTest?: boolean;
  alertKind?:
    | 'volume_spike'
    | 'whale_repeat_buy'
    | 'price_target'
    | 'copy_trade_signal'
    | 'followed_whale_activity'
    | 'watchlist_activity'
    | 'portfolio_activity'
    | 'whale_early_safe'
    | 'early_whale_entry'
    | 'swing_fib_oversold';
  pairAddress?: string;
  note?: string;
  tradeSide?: 'buy' | 'sell' | 'transfer';
  walletAddress?: string;
  walletLabel?: string;
  whaleEstimatedUsd?: number;
  preTradeTokenAmount?: number;
  postTradeTokenAmount?: number;
  soldPortionPct?: number;
  isSignificantDump?: boolean;
}

export interface AlertRuleConfig {
  enabled: boolean;
  multiplierThreshold: number;
  minLiquidityUsd: number;
  minVolume5mUsd: number;
  soundEnabled: boolean;
  browserNotifyEnabled: boolean;
  frequencyMode: NotificationFrequencyMode;
  minWhaleWinRatePct: number;
  onlyOptimalEntry?: boolean;
}

export interface SentimentReasonPoint {
  title: string;
  detail: string;
  impact: 'bullish' | 'bearish' | 'neutral';
  metricTag?: string;
}

export interface SentimentAnalysisResult {
  chainId?: string;
  mint: string;
  symbol: string;
  sentimentLabel: 'Strong Bullish' | 'Bullish' | 'Neutral' | 'Bearish' | 'Sell Pressure';
  score: number;
  summary: string;
  volumeDriver: string;
  orderFlowInsight: string;
  riskFactors: string[];
  tacticalWatch: string;
  keyReasons?: SentimentReasonPoint[];
  analyzedAt: string;
  metricsSnapshot: {
    buyRatio1h: number;
    volumeSpikeRatio: number;
    priceChange1h: number;
    liquidityUsd: number;
  };
}

export interface DeepMarketInsightResult {
  mint: string;
  symbol: string;
  directionalBias: 'bullish' | 'bearish' | 'neutral';
  confidencePct: number;
  correlationScore: number;
  headline: string;
  twitterSentimentSummary: string;
  redditSentimentSummary: string;
  volumeSpikeCorrelation: string;
  descriptiveAnalysis: string;
  watchTriggers: string[];
  analysisEngine?: 'gemini-ai' | 'quantitative-social-engine';
  analyzedAt: string;
}

export interface WatchlistCoinAiInsight {
  mint: string;
  symbol: string;
  name: string;
  chainId?: string;
  priceUsd?: number;
  priceChange24h?: number;
  sentiment: 'Bullish' | 'Bearish' | 'Neutral';
  sentimentScore: number;
  aiSummary: string;
  xBuzzHighlight: string;
  mediaHeadline: string;
  sourceUrl?: string;
  sourceName?: string;
}

export interface WatchlistAiSentimentInsightsResponse {
  empty?: boolean;
  overallBias: 'Bullish' | 'Bearish' | 'Neutral';
  overallScore: number;
  marketSummary: string;
  coinsAnalyzed: number;
  items: WatchlistCoinAiInsight[];
  groundingSources: Array<{ title: string; url: string }>;
  engine: 'gemini-search-grounding' | 'live-rss-news';
  warning?: string;
  updatedAt: string;
  cached?: boolean;
}

export interface SystemMetricsSample {
  timestamp: string;
  heapUsedMb: number;
  rssMb: number;
  systemMemUsedPct: number;
  marketLatencyMs: number;
}

export interface SystemMetricsResponse {
  timestamp: string;
  uptimeSec: number;
  rssMb: number;
  heapUsedMb: number;
  heapTotalMb: number;
  systemMemUsedPct: number;
  systemMemFreeMb: number;
  systemMemTotalMb: number;
  lastMarketFeedLatencyMs: number;
  rpcEndpointHost: string;
  telegramMonitorActive: boolean;
  lastMonitorTickAt: string | null;
  recentSamples: SystemMetricsSample[];
}

export interface FollowedWhaleTxPreview {
  signature: string;
  chainId?: string;
  timestamp: string;
  actionLabel: string;
  tradeSide?: 'buy' | 'sell' | 'transfer';
  coinSymbol?: string;
  coinName?: string;
  coinMint?: string;
  tokenAmount?: number;
  totalSupply?: number;
  supplySharePct?: number;
  remainingTokenAmount?: number;
  remainingSupplyPct?: number;
  preTradeTokenAmount?: number;
  postTradeTokenAmount?: number;
  soldPortionPct?: number;
  isSignificantDump?: boolean;
  estimatedUsd?: number;
  solDelta: number;
  feeSol: number;
  status: 'Success' | 'Failed';
  explorerUrl: string;
  coinBuyCount?: number;
  isEarlyBuy?: boolean;
  entryStage?: 'early' | 'past_early';
}

export interface WhaleLookupResult {
  walletAddress: string;
  solBalance: number;
  solPriceUsd: number;
  totalUsdValue: number;
  tokenCount: number;
  topTokens: Array<{
    mint: string;
    symbol: string;
    name: string;
    amount: number;
    valueUsd: number;
  }>;
  recentTransactions: FollowedWhaleTxPreview[];
  checkedAt: string;
}

export interface FollowedWhaleProfile {
  id: string;
  chainId?: string;
  ownerWalletAddress?: string;
  walletAddress: string;
  label: string;
  tags?: string[];
  notes?: string;
  active: boolean;
  autoTelegramNotify: boolean;
  lastSeenSignature?: string;
  lastActivitySummary?: string;
  recentActivities?: FollowedWhaleTxPreview[];
  lastCheckedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FollowedWhaleLiveActivityItem extends FollowedWhaleTxPreview {
  id: string;
  walletId: string;
  walletAddress: string;
  walletLabel: string;
}

export interface WhaleLeaderboardAccumulatingAsset {
  chainId?: string;
  mint: string;
  symbol: string;
  name: string;
  pairAddress: string;
  priceUsd: number;
  buyCount: number;
  netBuyUsd: number;
  priceChange1h: number;
  rugSafe: boolean;
  dexUrl: string;
}

export interface WhaleLeaderboardEntry {
  rank: number;
  chainId?: string;
  activeChains?: string[];
  walletAddress: string;
  label: string;
  trackRecordScore: number;
  trackRecordLabel: 'Verified Smart Money' | 'Active Whale' | 'Large Trader';
  totalTradingVolumeUsd: number;
  buyVolumeUsd: number;
  sellVolumeUsd: number;
  netBuyUsd: number;
  winRatePct: number;
  estimatedRoiPct: number;
  pnl30dUsd: number;
  pnl30dPct: number;
  isSmartMoney70Plus?: boolean;
  isFollowed?: boolean;
  totalTradesCount: number;
  buyTradesCount: number;
  sellTradesCount: number;
  solBalance: number;
  portfolioValueUsd: number;
  accumulatingAssets: WhaleLeaderboardAccumulatingAsset[];
  lastActiveAt: string;
}

export interface WhaleLeaderboardAssetInsight {
  chainId?: string;
  mint: string;
  symbol: string;
  name: string;
  pairAddress: string;
  priceUsd: number;
  priceChange1h: number;
  accumulatingWhaleCount: number;
  totalNetBuyUsd: number;
  avgWinRatePct: number;
  rugSafe: boolean;
  dexUrl: string;
}

export interface WhaleLeaderboardResponse {
  leaderboard: WhaleLeaderboardEntry[];
  topAccumulatedAssets: WhaleLeaderboardAssetInsight[];
  activeChain?: string;
  chainCounts?: Record<string, number>;
  updatedAt: string;
  cached?: boolean;
}

export interface CoinRecentActivityItem {
  chainId?: string;
  mint: string;
  pairAddress: string;
  symbol: string;
  name: string;
  source: 'watchlist' | 'portfolio' | 'both';
  priceUsd: number;
  priceChange5m: number;
  priceChange1h: number;
  volume5m: number;
  buyRatio1h: number;
  latestAction: 'BUY' | 'SELL' | 'MIXED';
  latestTradeUsd: number;
  latestTraderAddress: string;
  latestTradeAt: string;
  activitySummary: string;
  dexUrl: string;
}

export type SnipePhase = 'Early Breakout' | 'Active Momentum' | 'Watchlist' | 'Overextended';

export interface SnipeCandidate extends SolanaTokenMarket {
  buyRatio5m: number;
  volToLiqRatio1h: number;
  mcapToLiqRatio: number;
  snipeScore: number;
  snipePhase: SnipePhase;
  target25PriceUsd?: number;
  target50PriceUsd: number;
  snipeReasons: string[];
  expectancy?: TradeExpectancyMetrics;
  evValidated?: boolean;
}

export interface MintSecurityAudit {
  mint: string;
  mintAuthorityRenounced: boolean;
  freezeAuthorityDisabled: boolean;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  decimals: number;
  supplyUi: number;
  tokenProgram: string;
  checkedAt: string;
}

export interface SnipeAnalysisResult {
  mint: string;
  symbol: string;
  verdict: 'Snipe Ready' | 'Wait for Pullback' | 'High Risk';
  feasibility50Pct: string;
  entryZone: string;
  target50Reason: string;
  invalidationLevel: string;
  riskWarnings: string[];
  analyzedAt: string;
}

export type OhlcvTimeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

export interface OhlcvCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type WhaleEntityCategory =
  | 'smart_money'
  | 'fund'
  | 'market_maker'
  | 'exchange'
  | 'dev_wallet'
  | 'dex_contract'
  | 'bridge'
  | 'internal_transfer'
  | 'whale';

export type WhaleTxClassification =
  | 'real_buy'
  | 'real_sell'
  | 'same_owner_transfer'
  | 'bridge_transfer'
  | 'dex_contract';

export interface WhaleRecentTrade {
  txHash: string;
  kind: 'buy' | 'sell';
  usdValue: number;
  timestamp: string;
  txCategory?: WhaleTxClassification;
  categoryLabel?: string;
  isNoise?: boolean;
  noiseReason?: string;
  flowDirection?: string;
  counterpartyAddress?: string;
  counterpartyLabel?: string;
  pctOfDailyVolume?: number;
  pctOfSupply?: number;
  explorerUrl?: string;
}

export type WhaleAutoBehaviorTag =
  | 'Smart Money'
  | 'DEX Trader'
  | 'Bridge User'
  | 'CEX Connected'
  | 'Market Maker'
  | 'Dev / Deployer'
  | 'Internal Cluster';

export interface WhaleSmartContractStat {
  address: string;
  name: string;
  category: 'dex' | 'bridge' | 'exchange' | 'other';
  callCount: number;
}

export interface WhaleTradeSummary {
  walletAddress: string;
  buyCount: number;
  sellCount: number;
  totalBuyUsd: number;
  totalSellUsd: number;
  netBuyUsd: number;
  avgBuyUsd: number;
  isRoutineAccumulator: boolean;
  winRatePct?: number;
  pnl30dUsd?: number;
  pnl30dPct?: number;
  isSmartMoney70Plus?: boolean;
  lastTradeAt: string;
  recentTrades: WhaleRecentTrade[];
  entityCategory?: WhaleEntityCategory;
  entityLabel?: string;
  entityBadgeReason?: string;
  autoBehaviorTags?: WhaleAutoBehaviorTag[];
  smartContractInteractions?: WhaleSmartContractStat[];
  onChainProfileBasis?: string;
  isBridgeUserNoise?: boolean;
  fundingSources?: string[];
  flowDirection?: string;
  exchangeFlowContext?:
    | 'to_exchange'
    | 'from_exchange'
    | 'dex_accumulation'
    | 'dex_distribution'
    | 'internal_routing'
    | 'bridge_transit'
    | 'mixed';
  pctOfDailyVolume?: number;
  pctOfSupply?: number;
  historicalVerdict?: 'Usually Profitable' | 'Mixed / Breakeven' | 'Often Unprofitable' | 'Limited History';
  historicalSummary?: string;
  noiseTxCount?: number;
  realTxCount?: number;
  isNoiseEntity?: boolean;
  hasLinkedClusterHint?: boolean;
  linkedWalletHintCount?: number;
}

export interface TokenNetFlowTimeframeMetric {
  window: '1h' | '24h' | '7d';
  label: string;
  buyUsd: number;
  sellUsd: number;
  netFlowUsd: number;
  netFlowScore: number;
  status: 'Strong Accumulation' | 'Accumulation' | 'Neutral' | 'Distribution' | 'Strong Distribution';
  buySharePct: number;
  noiseExcludedUsd?: number;
  noiseExcludedCount?: number;
  sourceBasis: string;
}

export type WhaleClusterWalletRole =
  | 'main_trader'
  | 'swap_proxy'
  | 'bridge_relay'
  | 'vault_holder'
  | 'funding_hub'
  | 'exchange_deposit'
  | 'dex_contract';

export interface WhaleClusterLinkedWallet {
  address: string;
  chainId: string;
  relationship:
    | 'funding_parent'
    | 'funded_child'
    | 'asset_sweep_destination'
    | 'asset_source'
    | 'shared_funder_sibling'
    | 'exchange_counterparty'
    | 'bridge_relay';
  relationshipLabel: string;
  suspectedOwnerMatch: 'Very Strong (Same Owner)' | 'Strong (Direct Link)' | 'Likely Related';
  confidencePct: number;
  entityCategory: WhaleEntityCategory;
  entityLabel: string;
  inferredRole: WhaleClusterWalletRole;
  inferredRoleLabel: string;
  evidenceSummary: string;
  transferCount: number;
  totalSolOrNativeMoved: number;
  totalUsdMovedEst: number;
  holdsTargetOrMainAssets: boolean;
  realBuySellCount: number;
  nativeBalance: number;
  nativeSymbol: string;
  sampleTxHash?: string;
  sampleTxExplorerUrl?: string;
  explorerUrl: string;
}

export interface WhaleClusterTxItem {
  txHash: string;
  timestamp: string;
  txCategory: WhaleTxClassification;
  categoryLabel: string;
  isNoise: boolean;
  actionSummary: string;
  side: 'buy' | 'sell' | 'transfer_in' | 'transfer_out' | 'bridge' | 'contract';
  tokenSymbol: string;
  tokenAmount: number;
  usdValue: number;
  counterpartyAddress?: string;
  counterpartyLabel?: string;
  explorerUrl: string;
}

export interface WhaleWalletClusterTraceResponse {
  address: string;
  chainId: string;
  explorerUrl: string;
  entityCategory: WhaleEntityCategory;
  entityLabel: string;
  autoBehaviorTags?: WhaleAutoBehaviorTag[];
  smartContractInteractions?: WhaleSmartContractStat[];
  onChainProfileBasis?: string;
  walletRole: WhaleClusterWalletRole;
  walletRoleLabel: string;
  isProxyOrTransitWallet: boolean;
  confidencePct: number;
  forensicVerdict: string;
  ownerClusterSummary: string;
  nativeBalance: number;
  nativeSymbol: string;
  portfolioValueUsd: number;
  historicalVerdict: 'Usually Profitable' | 'Mixed / Breakeven' | 'Often Unprofitable' | 'Limited History';
  historicalSummary: string;
  scannedTxCount: number;
  realBuySellTxCount: number;
  swapOrBridgePassThroughCount: number;
  internalTransferCount: number;
  primaryRealOwnerWallet?: {
    address: string;
    reason: string;
    confidencePct: number;
    explorerUrl: string;
  } | null;
  linkedWallets: WhaleClusterLinkedWallet[];
  recentTransactions: WhaleClusterTxItem[];
  tracedAt: string;
  dataSource: string;
  cached?: boolean;
}

export type WhaleClusterGraphNodeRole =
  | 'funding_source'
  | 'pool_whale'
  | 'shared_cluster_member'
  | 'vault_or_child'
  | 'exchange'
  | 'bridge'
  | 'dex_contract';

export interface WhaleClusterGraphNode {
  id: string;
  address: string;
  shortAddress: string;
  label: string;
  role: WhaleClusterGraphNodeRole;
  entityCategory: WhaleEntityCategory;
  autoBehaviorTags?: WhaleAutoBehaviorTag[];
  clusterId?: string | null;
  clusterColor?: string | null;
  netUsd?: number;
  nativeBalance?: number;
  nativeSymbol?: string;
  txCount?: number;
  explorerUrl: string;
  isTarget?: boolean;
}

export type WhaleClusterGraphEdgeKind =
  | 'funding_transfer'
  | 'shared_funding_link'
  | 'asset_sweep'
  | 'exchange_flow'
  | 'bridge_transit'
  | 'dex_interaction';

export interface WhaleClusterGraphEdge {
  id: string;
  source: string;
  target: string;
  kind: WhaleClusterGraphEdgeKind;
  label: string;
  amountLabel?: string;
  txCount: number;
  confidencePct: number;
  isSameEntityLink: boolean;
  sampleTxExplorerUrl?: string;
}

export interface WhaleDetectedEntityCluster {
  clusterId: string;
  funderAddress: string;
  funderLabel: string;
  clusterKind: 'same_private_funder' | 'same_cex_funder' | 'direct_transfer_ring';
  confidencePct: number;
  memberAddresses: string[];
  totalFundingNative: number;
  nativeSymbol: string;
  evidenceSummary: string;
}

export interface WhaleFundingClusterGraphResponse {
  chainId: string;
  tokenSymbol?: string;
  analyzedWalletCount: number;
  nodes: WhaleClusterGraphNode[];
  edges: WhaleClusterGraphEdge[];
  clusters: WhaleDetectedEntityCluster[];
  summary: string;
  dataSource: string;
  fetchedAt: string;
  cached?: boolean;
}

export interface Whale2xCandidate extends SolanaTokenMarket {
  upside2xScore: number;
  target2xPriceUsd: number;
  routineWhaleCount: number;
  totalWhaleNetBuyUsd: number;
  whaleBuyCount: number;
  whaleSellCount: number;
  topWhales: WhaleTradeSummary[];
  belumBaggerLabel: string;
  netFlowTimeframes?: {
    h1: TokenNetFlowTimeframeMetric;
    h24: TokenNetFlowTimeframeMetric;
    d7: TokenNetFlowTimeframeMetric;
  };
  noiseStats?: {
    totalEvents: number;
    realTradeEvents: number;
    noiseEvents: number;
    internalTransferCount: number;
    bridgeCount: number;
    dexContractCount: number;
  };
  tokenSupplyEstimate?: number;
}

export interface Whale2xAnalysisResult {
  mint: string;
  symbol: string;
  verdict: 'Strong 2x Accumulation' | 'Watch Confirmation' | 'Distribution Warning';
  thesis2x: string;
  whaleBehaviorRead: string;
  chartStructureRead: string;
  invalidationLevel: string;
  riskFactors: string[];
  analyzedAt: string;
}

export interface PoolRecentTrade {
  id: string;
  txHash: string;
  walletAddress: string;
  kind: 'buy' | 'sell';
  usdValue: number;
  tokenAmount: number;
  priceUsd: number;
  timestamp: string;
  isWhale?: boolean;
  whaleTier?: 'Mega Whale' | 'Whale';
  liquiditySharePct?: number;
}

export interface CustomPriceAlertTarget {
  mint: string;
  pairAddress: string;
  symbol: string;
  abovePrice: number | null;
  belowPrice: number | null;
  isRetestSupport?: boolean;
  retestSupportPrice?: number | null;
  retestBaselinePrice?: number | null;
  updatedAt: string;
}

export interface FollowWhaleChartAnalysis {
  mint: string;
  symbol: string;
  signal: 'Follow Whale (Upside Setup)' | 'Wait Confirmation' | 'Avoid / Distribution';
  targetUpsideRange: string;
  chartRead: string;
  whaleFlowRead: string;
  followStrategy: string;
  riskNotes: string[];
  analyzedAt: string;
}

export interface QualifiedWhaleSummary {
  walletAddress: string;
  buyCount: number;
  sellCount: number;
  totalBuyUsd: number;
  totalSellUsd: number;
  netBuyUsd: number;
  avgBuyUsd: number;
  solBalance: number;
  portfolioValueUsd: number;
  topHoldings: string[];
  trackRecordScore: number;
  trackRecordLabel: 'Verified Smart Money' | 'Active Whale' | 'Large Trader';
  winRatePct?: number;
  lastTradeAt: string;
}

export interface AntiRugAuditCandidate extends SolanaTokenMarket {
  mintAuthorityRenounced: boolean;
  freezeAuthorityDisabled: boolean;
  top10HoldersPct: number | null;
  rugSafetyScore: number;
  rugRiskLevel: 'Safe / Low' | 'Caution' | 'High Risk / Dump';
  devDumpDetected: boolean;
  dumpWarningReason: string | null;
  buyPressurePct: number;
  sellPressurePct: number;
  netFlowRecentUsd: number;
  activeTradersCount: number;
  uniqueBuyersCount: number;
  target12PriceUsd: number;
  stopLoss6PriceUsd: number;
  target25PriceUsd?: number;
  target50PriceUsd?: number;
  stopLossPriceUsd?: number;
  expectancy?: TradeExpectancyMetrics;
  repeatProfitWhaleCount: number;
  qualifiedWhales: QualifiedWhaleSummary[];
  safetyChecks: string[];
}

export interface MiniSentimentGaugeResult {
  mint: string;
  pairAddress: string;
  symbol: string;
  confidenceScore: number;
  bias: 'Strong Bullish' | 'Lean Bullish' | 'Neutral' | 'Lean Bearish' | 'Bearish / Caution';
  shortTermOutlook: string;
  actionHint: string;
  buyPressurePct: number;
  analyzedAt: string;
}

export interface DirectRoutePoolCandidate {
  pairAddress: string;
  dexId: string;
  dexLabel: string;
  quoteSymbol: string;
  liquidityUsd: number;
  volume24hUsd: number;
  priceUsd: number;
  swapUrl: string;
  isRequestedPair: boolean;
}

export interface DirectRouteVerificationResponse {
  mint: string;
  symbol: string;
  optimalDexId: string;
  optimalDexLabel: string;
  optimalPairAddress: string;
  optimalLiquidityUsd: number;
  optimalSwapUrl: string;
  jupiterQuoteVerified: boolean;
  jupiterRouteLabels: string[];
  estimatedPriceImpactPct: number | null;
  poolsVerifiedCount: number;
  totalLiquidityUsd: number;
  requestedPairVerified: boolean;
  pools: DirectRoutePoolCandidate[];
  verifiedAt: string;
}

export interface SmartEntryAiAnalysis {
  mint: string;
  symbol: string;
  engine: 'gemini-ai' | 'quantitative-demand-engine';
  entryAction:
    | 'ENTER NOW (NEAR DEMAND)'
    | 'WAIT FOR DEMAND RETEST'
    | 'AVOID / WAIT CONFIRMATION';
  demandZoneLow: number;
  demandZoneHigh: number;
  keySupportPrice: number;
  keyResistancePrice?: number;
  demandConfidencePct: number;
  demandRead: string;
  entryTriggerNote: string;
  atrStopRationale: string;
  tpRangeRationale: string;
  analyzedAt: string;
}

export interface WalletTxHistoryItem {
  signature: string;
  timestamp: string;
  status: 'Success' | 'Failed';
  slot: number;
  feeSol: number;
  solDelta: number;
  txType: string;
  explorerUrl: string;
}

export interface WeeklyPnlBarPoint {
  weekKey: string;
  weekLabel: string;
  realizedPnlUsd: number;
  realizedPnlSol: number;
  inflowSol: number;
  outflowSol: number;
  feesSol: number;
  txCount: number;
  swapCount: number;
}

export interface CopyTradeWhaleToken {
  chainId?: string;
  mint: string;
  pairAddress: string;
  symbol: string;
  name: string;
  priceUsd: number;
  buyCount: number;
  netBuyUsd: number;
  priceChange1h: number;
  priceChange24h: number;
  rugSafe: boolean;
  dexUrl: string;
}

export interface CopyTradeWhaleProfile {
  walletAddress: string;
  solBalance: number;
  portfolioValueUsd: number;
  topHoldings: string[];
  trackRecordScore: number;
  trackRecordLabel: 'Verified Smart Money' | 'Active Whale' | 'Large Trader';
  winRatePct: number;
  estimatedRoiPct: number;
  totalBuysCount: number;
  totalNetBuyUsd: number;
  avgOrderUsd: number;
  activeTokens: CopyTradeWhaleToken[];
  recommendedStrategy: {
    allocationSol: number;
    takeProfitPct: number;
    stopLossPct: number;
    maxSlippageBps: number;
    styleLabel: string;
  };
  expectancy?: TradeExpectancyMetrics;
  evValidated?: boolean;
  lastActiveAt: string;
}

export type SmartRouteDexName = 'Raydium' | 'Jupiter' | 'Orca' | 'Pump.fun';

export interface SmartOrderRoutingConfig {
  enabled: boolean;
  splitThresholdSol: number;
  preferredDexes: SmartRouteDexName[];
  maxPools: number;
}

export interface SmartRouteLeg {
  dexLabel: string;
  poolType:
    | 'Raydium CLMM/AMM'
    | 'Jupiter Aggregator'
    | 'Orca Whirlpool'
    | 'Meteora DLMM'
    | 'Pump.fun Bonding / PumpSwap';
  pairAddress: string;
  sharePct: number;
  allocationSol: number;
  allocationUsd: number;
  liquidityUsd: number;
  singlePoolSlippageBps: number;
  routedSlippageBps: number;
  swapUrl: string;
}

export interface SmartOrderRoutePlan {
  mint: string;
  symbol: string;
  totalAllocationSol: number;
  totalAllocationUsd: number;
  solPriceUsd: number;
  splitThresholdSol: number;
  isSplitTriggered: boolean;
  strategyLabel: string;
  singleDexWorstSlippageBps: number;
  routedAvgSlippageBps: number;
  slippageSavedBps: number;
  slippageSavedPct: number;
  maxSlippageBps: number;
  maxSlippagePct: number;
  estimatedSlippageBps: number;
  estimatedSlippagePct: number;
  jupiterQuoteVerified: boolean;
  jupiterPriceImpactBps: number | null;
  executionBlocked: boolean;
  abortReason: string | null;
  slippageStatus: 'SAFE' | 'CAUTION' | 'ABORTED_HIGH_SLIPPAGE';
  poolsAnalyzed: number;
  legs: SmartRouteLeg[];
  computedAt: string;
}

export interface CopyTradeGuardedExecuteResponse {
  status: 'ALLOWED' | 'ABORTED_SLIPPAGE';
  mint: string;
  symbol: string;
  allocationSol: number;
  maxSlippageBps: number;
  maxSlippagePct: number;
  estimatedSlippageBps: number;
  estimatedSlippagePct: number;
  jupiterPriceImpactBps: number | null;
  poolLiquidityUsd: number;
  dexRouteLabel: string;
  swapUrl: string | null;
  abortReason: string | null;
  checkedAt: string;
}

export interface CopyTradeStrategy {
  id: string;
  walletAddress: string;
  whaleLabel: string;
  trackRecordScore: number;
  winRatePct: number;
  allocationSol: number;
  takeProfitPct: number;
  stopLossPct: number;
  maxSlippageBps: number;
  aggressiveSlippageGuard?: boolean;
  autoTelegramNotify: boolean;
  active: boolean;
  smartOrderRouting?: SmartOrderRoutingConfig;
  focusTokens: CopyTradeWhaleToken[];
  expectancy?: TradeExpectancyMetrics;
  evValidated?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SavedWalletSessionMeta {
  address: string;
  provider: WalletProviderType;
  walletChain?: string;
  isEvm?: boolean;
  verified: boolean;
  authMethod?: 'onchain_tx' | 'ed25519_sig' | 'evm_typed_data_v4' | 'evm_personal_sign' | 'manual';
  onChainVerified?: boolean;
  onChainTxSignature?: string;
  signature?: string;
  verifiedAt?: string;
  lastActivityAt?: number;
  savedAt: string;
}

export interface TelegramDeliveryLog {
  id: string;
  kind:
    | 'volume_spike'
    | 'price_target'
    | 'whale_repeat_buy'
    | 'copy_trade_signal'
    | 'followed_whale_activity'
    | 'watchlist_activity'
    | 'portfolio_activity'
    | 'whale_early_safe'
    | 'early_whale_entry'
    | 'swing_fib_oversold'
    | 'test';
  symbol: string;
  messagePreview: string;
  status: 'sent' | 'failed';
  error?: string;
  sentAt: string;
}

export interface WhaleEarlyEntryConfig {
  enabled: boolean;
  autoTelegramAlert: boolean;
  maxPairAgeHours: number;
  maxMarketCapUsd: number;
  minLiquidityUsd: number;
  minWhaleNetBuyUsd: number;
  minWhaleBuyCount: number;
  minWhaleWinRatePct?: number;
  minRugSafetyScore: number;
  maxTop10HoldersPct: number;
  requireMintRenounced: boolean;
  requireFreezeDisabled: boolean;
  excludeDevDump: boolean;
  maxPriceChange24hPct: number;
  minBuyPressurePct: number;
  targetUpsideMultiplier: number;
  updatedAt: string;
}

export interface WhaleEarlyEntryWhaleInfo {
  walletAddress: string;
  buyCount: number;
  sellCount: number;
  totalBuyUsd: number;
  netBuyUsd: number;
  avgBuyUsd: number;
  solBalance: number;
  portfolioValueUsd: number;
  trackRecordScore: number;
  trackRecordLabel: 'Verified Smart Money' | 'Active Whale' | 'Large Trader';
  winRatePct?: number;
  lastTradeAt: string;
}

export interface WhaleEarlySafeCandidate {
  chainId?: string;
  mint: string;
  pairAddress: string;
  dexId: string;
  symbol: string;
  name: string;
  logoUri?: string;
  priceUsd: number;
  priceChange5m: number;
  priceChange1h: number;
  priceChange6h: number;
  priceChange24h: number;
  volume5m: number;
  volume1h: number;
  volume24h: number;
  liquidityUsd: number;
  marketCap: number;
  pairCreatedAt?: number;
  pairAgeHours: number | null;
  pairAgeLabel: string;
  url: string;
  mintAuthorityRenounced: boolean;
  freezeAuthorityDisabled: boolean;
  top10HoldersPct: number | null;
  rugSafetyScore: number;
  rugRiskLevel: 'Safe / Low' | 'Caution' | 'High Risk / Dump';
  devDumpDetected: boolean;
  buyPressurePct: number;
  netFlowRecentUsd: number;
  totalWhaleNetBuyUsd: number;
  whaleBuyOrdersCount: number;
  potentialUpsideScore: number;
  targetUpsidePriceUsd: number;
  targetUpsideMultiplier: number;
  target25PriceUsd?: number;
  target50PriceUsd?: number;
  stopLossPriceUsd?: number;
  expectancy?: TradeExpectancyMetrics;
  safeReasons: string[];
  earlyWhales: WhaleEarlyEntryWhaleInfo[];
}

export interface WhaleEarlySafeScanResponse {
  candidates: WhaleEarlySafeCandidate[];
  config: WhaleEarlyEntryConfig;
  activeChain?: string;
  chainCounts?: Record<string, number>;
  scannedPoolsCount: number;
  passedSafetyCount: number;
  updatedAt: string;
  cached?: boolean;
}

export interface TelegramSubscriptionState {
  enabled: boolean;
  chatId: string;
  notifyVolumeSpike: boolean;
  notifyPriceTarget: boolean;
  notifyWhaleRepeat: boolean;
  notifyFollowedWhales: boolean;
  notifyWatchlistPortfolio: boolean;
  frequencyMode: NotificationFrequencyMode;
  minWhaleWinRatePct?: number;
  onlyOptimalEntry?: boolean;
  multiplierThreshold: number;
  minLiquidityUsd: number;
  minVolume5mUsd: number;
  priceTargets: Record<string, CustomPriceAlertTarget>;
  trackedMints: string[];
  watchlistMints: string[];
  portfolioMints: string[];
  notifySwingFibOversold?: boolean;
  swingTimeframe?: SwingTradeTimeframe;
  swingStochOversoldThreshold?: number;
  swingRsiOversoldThreshold?: number;
  swingWatchSymbols?: string[];
  enabledChains?: string[];
  deliveryLogs: TelegramDeliveryLog[];
  lastTickAt: string | null;
}

export interface TelegramStatusResponse {
  botConfigured: boolean;
  botUsername: string | null;
  monitorIntervalSec: number;
  subscription: TelegramSubscriptionState;
  recentServerAlerts?: VolumeAlertEvent[];
}

export interface TelegramDetectedChat {
  chatId: string;
  title: string;
  username?: string;
  type: string;
}

export type EarlyCoinRiskLevel = 'Low' | 'Medium' | 'High';

export interface EarlyWhaleEntryCoin {
  chainId?: string;
  mint: string;
  pairAddress: string;
  dexId: string;
  symbol: string;
  name: string;
  logoUri?: string;
  priceUsd: number;
  priceChange5m: number;
  priceChange1h: number;
  priceChange24h: number;
  volume5m: number;
  volume1h: number;
  volume24h: number;
  liquidityUsd: number;
  marketCap: number;
  pairCreatedAt?: number;
  pairAgeHours: number | null;
  pairAgeLabel: string;
  url: string;
  riskLevel: EarlyCoinRiskLevel;
  rugSafetyScore: number;
  mintAuthorityRenounced: boolean;
  freezeAuthorityDisabled: boolean;
  top10HoldersPct: number | null;
  devDumpDetected: boolean;
  safetyNotes: string[];
  source: 'followed_whale' | 'market_whale_suggestion' | 'newly_released_strict';
  target25PriceUsd?: number;
  target50PriceUsd?: number;
  stopLossPriceUsd?: number;
  strictFilterPassed?: boolean;
  strictFilterReasons?: string[];
  minWinRateRequired?: number;
  minAccumulationUsdRequired?: number;
  whaleTrustScore?: number;
  whaleTrustTier?: string;
  whaleTrustBreakdown?: {
    winRateContribution: number;
    profitFactorContribution: number;
    safetyAccumContribution: number;
  };
  expectancy?: TradeExpectancyMetrics;
  buyRatio5m?: number;
  buyRatio1h?: number;
  txns5mBuys?: number;
  txns5mSells?: number;
  volumeSpikeRatio?: number;
  jupiterVerified?: boolean;
  jupiterPriceImpactPct?: number;
  jupiterRouteLabel?: string;
  evmSecurityVerified?: boolean;
  evmIsHoneypot?: boolean;
  evmBuyTaxPct?: number | null;
  evmSellTaxPct?: number | null;
  evmIsMintable?: boolean;
  evmIsBlacklisted?: boolean;
  evmSecuritySource?: string;
  solSecurityVerified?: boolean;
  solLpLockedPct?: number | null;
  solRugCheckScore?: number | null;
  solDeployerRisk?: boolean;
  solHasDangerRisk?: boolean;
  solSecuritySource?: string;
  stickyRetained?: boolean;
  pumpFunLive?: {
    creator: string;
    bondingCurveKey: string;
    signature?: string;
    initialSolAmount: number;
    marketCapSol: number;
    createdAt: string;
  };
  accumulatedByWhale: {
    walletAddress: string;
    walletLabel: string;
    actionLabel: string;
    accumulatedUsd: number;
    totalAccumulatedUsd?: number;
    winRatePct?: number;
    tokenAmount: number;
    accumulatedAt: string;
    txSignature?: string;
    explorerUrl?: string;
    isFollowed: boolean;
  };
}

export interface ScanDiagnosticsChainCount {
  chainId: string;
  discovered: number;
  passedPrefilter: number;
  audited: number;
  qualified: number;
}

export interface ScanDiagnosticsRejectionReason {
  reason: string;
  count: number;
}

export interface ScanDiagnostics {
  mode: 'std' | 'ultra_strict';
  totalDiscovered: number;
  totalPassedPrefilter: number;
  totalAudited: number;
  totalQualified: number;
  byChain: ScanDiagnosticsChainCount[];
  topRejectionReasons: ScanDiagnosticsRejectionReason[];
}

export interface EarlyWhaleEntryResponse {
  followedEntries: EarlyWhaleEntryCoin[];
  suggestedEntries: EarlyWhaleEntryCoin[];
  newlyReleasedEntries?: EarlyWhaleEntryCoin[];
  followedWhalesCount: number;
  lowRiskCount: number;
  strictQualifiedCount?: number;
  newlyReleasedStrictCount?: number;
  minWinRateRequired?: number;
  minAccumulationUsdRequired?: number;
  scanDiagnostics?: ScanDiagnostics;
  updatedAt: string;
  cached?: boolean;
}

export interface DismissedEntryCoin {
  mint: string;
  symbol: string;
  name?: string;
  reason?: string;
  dismissedAt: string;
}

export interface WalletProfileState {
  walletKey: string;
  followedWhales: FollowedWhaleProfile[];
  copyTradeStrategies: CopyTradeStrategy[];
  watchlistMints: string[];
  customMints: string[];
  dismissedEntryCoins?: DismissedEntryCoin[];
  customPriceAlerts: Record<string, CustomPriceAlertTarget>;
  alertConfig?: AlertRuleConfig;
  earlyPushEnabled: boolean;
  updatedAt: string;
}

export interface WalletProfileResponse {
  walletKey: string;
  isAuthenticated: boolean;
  ownerWalletAddress?: string | null;
  ownerProvider?: string | null;
  ownerWalletChain?: string | null;
  profile: WalletProfileState;
}

export interface TokenPnlTradeItem {
  signature: string;
  timestamp: string;
  status: 'Success' | 'Failed';
  side: 'buy' | 'sell' | 'transfer_in' | 'transfer_out';
  txType: string;
  tokenDelta: number;
  absTokenAmount: number;
  solDelta: number;
  usdcDelta: number;
  feeSol: number;
  estimatedUsd: number;
  executionPriceUsd: number | null;
  realizedPnlUsd: number | null;
  realizedPnlPct: number | null;
  costBasisSoldUsd: number | null;
  explorerUrl: string;
}

export interface TokenPnlHistoryResponse {
  walletAddress: string;
  mint: string;
  symbol?: string;
  currentPriceUsd: number;
  solPriceUsd: number;
  scannedTxCount: number;
  matchedTxCount: number;
  totalBoughtTokens: number;
  totalBoughtUsd: number;
  totalSoldTokens: number;
  totalSoldUsd: number;
  avgBuyPriceUsd: number | null;
  avgSellPriceUsd: number | null;
  netTokenFromHistory: number;
  currentHoldingTokens: number;
  currentHoldingValueUsd: number;
  remainingCostBasisUsd: number;
  realizedPnlUsd: number;
  realizedPnlPct: number | null;
  unrealizedPnlUsd: number;
  unrealizedPnlPct: number | null;
  totalPnlUsd: number;
  totalPnlPct: number | null;
  totalFeesSol: number;
  winTrades: number;
  lossTrades: number;
  trades: TokenPnlTradeItem[];
  fetchedAt: string;
  cached?: boolean;
}

export interface WhaleCoinPositionPnl {
  mint: string;
  symbol: string;
  name: string;
  logoUri?: string;
  pairAddress?: string;
  dexUrl?: string;
  holdingStatus: 'holding' | 'partial_tp' | 'exited';
  status: 'profit' | 'loss' | 'breakeven';
  currentHoldingTokens: number;
  currentHoldingValueUsd: number;
  currentPriceUsd: number;
  avgBuyPriceUsd: number | null;
  totalBoughtTokens: number;
  totalBoughtUsd: number;
  totalSoldTokens: number;
  totalSoldUsd: number;
  unrealizedPnlUsd: number;
  unrealizedPnlPct: number | null;
  realizedPnlUsd: number;
  totalPnlUsd: number;
  totalPnlPct: number | null;
  lastTradeSide?: 'buy' | 'sell' | 'transfer_in' | 'transfer_out';
  lastTradeAt?: string;
  pnlBasisSource: 'onchain_cost_basis' | 'market_24h_proxy';
}

export interface WhaleLivePositionsResponse {
  walletAddress: string;
  solBalance: number;
  solPriceUsd: number;
  totalPortfolioUsd: number;
  positions: WhaleCoinPositionPnl[];
  winningCount: number;
  losingCount: number;
  totalUnrealizedPnlUsd: number;
  scannedTxCount: number;
  fetchedAt: string;
  cached?: boolean;
}

export interface TokenTopWhaleHolder {
  walletAddress: string;
  holdingTokens: number;
  holdingUsd: number;
  avgBuyPriceUsd: number | null;
  totalBoughtUsd: number;
  totalBoughtTokens: number;
  sharePct?: number | null;
  tag?: string;
  isContract?: boolean;
  isLocked?: boolean;
  isInsider?: boolean;
  isCreator?: boolean;
  source: 'onchain_tx' | 'pool_trades' | 'holder_snapshot';
  lastTradeAt?: string;
}

export interface TokenTopWhalesResponse {
  mint: string;
  pairAddress?: string;
  chainId?: string;
  currentPriceUsd: number;
  top10ConcentrationPct?: number | null;
  holderCount?: number | null;
  holderSource?: 'goplus' | 'rugcheck' | 'solana_rpc' | 'pool_trades' | 'mixed';
  whales: TokenTopWhaleHolder[];
  fetchedAt: string;
  cached?: boolean;
}

export interface NewListingTokenItem extends SolanaTokenMarket {
  ageMinutes: number;
  ageLabel: string;
  whaleCount: number;
  whaleBuyCount: number;
  whaleTotalBuyUsd: number;
  whaleNetBuyUsd: number;
  topWhaleWinRatePct: number;
  rugSafetyScore: number;
  mintAuthorityRenounced: boolean;
  freezeAuthorityDisabled: boolean;
  top10HoldersPct: number | null;
  devDumpDetected: boolean;
  upsideProbabilityPct: number;
  minProfitOpportunityPct: number;
  target25PriceUsd: number;
  target50PriceUsd: number;
  stopLossPriceUsd: number;
  expectancy: TradeExpectancyMetrics;
  callQualified: boolean;
  callReasons: string[];
  filterBlockReasons: string[];
}

export interface NewListingsResponse {
  items: NewListingTokenItem[];
  maxAgeMinutes: number;
  minWhales: number;
  activeChain?: string;
  chainCounts?: Record<string, number>;
  radar24hCount: number;
  radarAgeMatchedCount: number;
  callQualifiedCount: number;
  updatedAt: string;
  cached?: boolean;
}

export interface MarketHeatDriver {
  mint: string;
  symbol: string;
  chainId?: string;
  dexId: string;
  volume1hUsd: number;
  priceChange1h: number;
  buyRatio1h: number;
}

export interface MarketHeatResponse {
  dominantSentiment: 'Bullish' | 'Bearish' | 'Neutral';
  heatScore: number;
  marketHeatHeadline: string;
  aiNarrative: string;
  keySignal: string;
  totalVolume1hUsd: number;
  buyVolume1hEstUsd: number;
  sellVolume1hEstUsd: number;
  txns1hBuys: number;
  txns1hSells: number;
  buyPressure1hPct: number;
  weightedChange1hPct: number;
  bullishTokensCount: number;
  bearishTokensCount: number;
  neutralTokensCount: number;
  tokenCount: number;
  topHeatDrivers: MarketHeatDriver[];
  engine: 'gemini-ai' | 'quantitative-engine';
  updatedAt: string;
  cached?: boolean;
}

export type SwingTradeTimeframe = '1h' | '4h' | '1d';
export type SwingTradeDirection = 'LONG' | 'SHORT';
export type SwingDirectionFilter = 'auto' | 'long' | 'short';
export type SwingFibAnchorMode = 'LOW_TO_HIGH' | 'HIGH_TO_LOW';

export type SwingReversalPhase =
  | 'BULLISH_TO_BEARISH_CONFIRMED'
  | 'BEARISH_TO_BULLISH_CONFIRMED'
  | 'EARLY_BEARISH_SHIFT'
  | 'EARLY_BULLISH_SHIFT'
  | 'UPTREND_CONTINUATION'
  | 'DOWNTREND_CONTINUATION';

export type SwingTrendAuthenticity = 'REAL_BULLISH' | 'REAL_BEARISH' | 'FAKE_OR_CHOPPY';

export interface SwingReversalCriterion {
  key: 'structure_break' | 'pivot_shift' | 'ema_alignment' | 'momentum_confirm';
  label: string;
  passed: boolean;
  detail: string;
}

export interface SwingReversalMathMetrics {
  efficiencyRatio: number;
  regressionSlopePct: number;
  emaSlopePct: number;
  rsi14: number;
  stochK: number;
  directionalVolumePct: number;
}

export interface SwingReversalAnalysis {
  phase: SwingReversalPhase;
  fromTrend: 'BULLISH' | 'BEARISH';
  toTrend: 'BULLISH' | 'BEARISH';
  isReversalConfirmed: boolean;
  trendAuthenticity?: SwingTrendAuthenticity;
  trendAuthenticityLabel?: string;
  mathMetrics?: SwingReversalMathMetrics;
  reversalStatusLabel: string;
  reversalStrengthPct: number;
  passedCriteriaCount: number;
  totalCriteriaCount: number;
  chochLevelPrice: number;
  reversalPivotPrice: number;
  reversalPivotTimestamp?: number;
  previousPivotPrice: number;
  invalidationPrice: number;
  summary: string;
  criteria: SwingReversalCriterion[];
}

export interface SwingFibonacciLevels {
  direction?: SwingTradeDirection;
  fibAnchorMode?: SwingFibAnchorMode;
  swingHigh: number;
  swingLow: number;
  fib236: number;
  fib382: number;
  fib500: number;
  fib618: number;
  fib786: number;
  ext1272: number;
  ext1618: number;
  retracementPct: number;
  currentFibZone: string;
  fibSafe: boolean;
  inFib618To786: boolean;
}

export interface SwingStochasticPoint {
  timestamp: number;
  k: number;
  d: number;
}

export interface GoldenPocketReversalSignal {
  detected: boolean;
  direction?: SwingTradeDirection;
  status: 'GOLDEN_POCKET_REVERSAL' | 'FAKEOUT_OR_BREAKDOWN_WATCH' | 'NONE';
  distanceTo0618Pct: number;
  volumeSurgeRatio: number;
  sellVolumePct: number;
  bounceConfirmed: boolean;
  massiveSellWarning: boolean;
  headline: string;
  reason: string;
}

export interface SwingMtfConfluenceZone {
  priceLevel: number;
  labels: string[];
  spreadPct: number;
  strength: 'Strong (3 TF)' | 'Moderate (2 TF)';
}

export interface SwingMtfFibResponse {
  symbol: string;
  priceUsd: number;
  dominantDirection?: SwingTradeDirection;
  fibs: {
    h4: SwingFibonacciLevels | null;
    d1: SwingFibonacciLevels | null;
    w1: SwingFibonacciLevels | null;
  };
  sources: {
    h4: string;
    d1: string;
    w1: string;
  };
  confluenceZones: SwingMtfConfluenceZone[];
  updatedAt: string;
  cached?: boolean;
}

export type GoldenPocketAiTimeframe = '1d' | '4h' | '30m' | '15m' | '5m' | '1m';

export interface GoldenPocketTimeframeStep {
  timeframe: GoldenPocketAiTimeframe;
  trendBias: 'Bullish' | 'Bearish' | 'Neutral / Consolidation';
  volumeSignal: string;
  fib0618Relation: string;
  priceActionNote: string;
}

export interface SwingGoldenPocketAiResponse {
  symbol: string;
  currentPriceUsd: number;
  direction?: SwingTradeDirection;
  fibAnchorMode?: SwingFibAnchorMode;
  verdict: 'GOLDEN_POCKET_REVERSAL_VALID' | 'FAKEOUT_POTENTIAL_RECLAIM' | 'BREAKDOWN_MASSIVE_SELL';
  confidencePct: number;
  summary: string;
  sellVolumeDiagnosis: string;
  timeframeSequence: GoldenPocketTimeframeStep[];
  entryPlan: string;
  invalidationPrice: number;
  reclaimTriggerPrice: number;
  model: string;
  analyzedAt: string;
  cached?: boolean;
}

export interface SwingTradeCandidate {
  symbol: string;
  name: string;
  category: string;
  sourceExchange: string;
  verifiedPlatforms?: string[];
  verifiedPlatformCount?: number;
  chainId?: string;
  mintAddress?: string;
  pairAddress?: string;
  dexUrl?: string;
  liquidityUsd?: number;
  timeframe: SwingTradeTimeframe;
  direction?: SwingTradeDirection;
  fibAnchorMode?: SwingFibAnchorMode;
  trendBiasDetected?: 'BULLISH' | 'BEARISH';
  trendDetectionReason?: string;
  reversalAnalysis?: SwingReversalAnalysis;
  priceUsd: number;
  priceChange24h: number;
  volume24hUsd: number;
  pullbackFromHighPct: number;
  bounceFromLowPct?: number;
  ema20: number;
  ema50: number;
  ema200: number;
  trendStatus:
    | 'Intact Uptrend (Healthy Pullback)'
    | 'Intact Downtrend (Relief Bounce)'
    | 'Support Consolidation'
    | 'Resistance Consolidation'
    | 'Broken Trend / Caution';
  trendIntact: boolean;
  rsi14: number;
  isRsiOversold: boolean;
  isRsiOverbought?: boolean;
  stochasticK: number;
  stochasticD: number;
  stochasticStatus:
    | 'Bullish Cross Oversold'
    | 'Bearish Cross Overbought'
    | 'Oversold'
    | 'Overbought'
    | 'Neutral';
  isStochOversold: boolean;
  isStochOverbought?: boolean;
  isOversoldAny: boolean;
  isOverboughtAny?: boolean;
  isOscillatorConfirmed?: boolean;
  qualifiesSafeFibOversoldEntry: boolean;
  fib: SwingFibonacciLevels;
  goldenPocketSignal?: GoldenPocketReversalSignal;
  recommendedEntryPrice?: number;
  entryActionStatus?:
    | 'ENTRY_NOW'
    | 'SET_LIMIT_BUY'
    | 'SET_LIMIT_SHORT'
    | 'WAIT_PULLBACK'
    | 'WAIT_BOUNCE'
    | 'INVALIDATION_WARNING';
  entryActionLabel?: string;
  safeEntryZoneLow: number;
  safeEntryZoneHigh: number;
  stopLossPrice: number;
  target1Price: number;
  target2Price: number;
  riskRewardRatio: number;
  swingScore: number;
  entryReadiness:
    | 'Ready to Enter (Pullback + Fib + Stoch OS)'
    | 'Ready to Short (Bounce + Fib + Stoch OB)'
    | 'Watch Zone'
    | 'Not Safe Yet';
  candles: OhlcvCandle[];
  stochasticSeries: SwingStochasticPoint[];
  ema50Series?: Array<{ timestamp: number; value: number }>;
  ema200Series?: Array<{ timestamp: number; value: number }>;
  rsiSeries?: Array<{ timestamp: number; value: number }>;
  reasons: string[];
  updatedAt: string;
}

export interface SwingTradeScannerResponse {
  timeframe: SwingTradeTimeframe;
  candidates: SwingTradeCandidate[];
  verifiedUniverseCount?: number;
  readyCount: number;
  longCount?: number;
  shortCount?: number;
  fib618To786OversoldCount: number;
  goldenPocketDetectedCount?: number;
  pullbackIntactCount: number;
  oversoldCount: number;
  updatedAt: string;
  cached?: boolean;
}

export interface SwingNewsSentimentItem {
  id: string;
  platform: 'X (Twitter)' | 'Crypto News' | 'Web Research';
  author: string;
  title: string;
  summary: string;
  sentiment: 'Bullish' | 'Bearish' | 'Neutral';
  publishedAt: string;
  url: string;
}

export interface SwingCoinSentimentResponse {
  symbol: string;
  name: string;
  overallSentiment: 'Bullish' | 'Bearish' | 'Neutral';
  sentimentScore: number;
  xSentimentSummary: string;
  catalystSummary: string;
  riskNote: string;
  items: SwingNewsSentimentItem[];
  groundingSources: Array<{ title: string; url: string }>;
  engine: 'gemini-search-grounding' | 'live-rss-news';
  warning?: string;
  analyzedAt: string;
  cached?: boolean;
}

export interface SwingSupportNewsFeedItem {
  id: string;
  symbol: string;
  coinName: string;
  supportReason: string;
  platform: 'X (Twitter)' | 'Crypto News' | 'Google Search';
  sourceName: string;
  title: string;
  summary: string;
  sentiment: 'Bullish' | 'Bearish' | 'Neutral';
  publishedAt: string;
  url: string;
}

export interface SwingSupportNewsFeedResponse {
  coinsCovered: Array<{
    symbol: string;
    name: string;
    supportReason: string;
  }>;
  headlines: SwingSupportNewsFeedItem[];
  groundingSources: Array<{ title: string; url: string }>;
  engine: 'gemini-search-grounding' | 'live-rss-news';
  warning?: string;
  updatedAt: string;
  cached?: boolean;
}

export type SwingBacktestTpMode = 'fib_0382' | 'swing_high' | 'fixed_pct';
export type SwingBacktestSlMode = 'below_fib_786' | 'fixed_pct';

export interface SwingBacktestParams {
  symbol: string;
  timeframe: '1h' | '4h';
  directionMode?: SwingDirectionFilter;
  fibEntryLow: number;
  fibEntryHigh: number;
  stochOversoldMax: number;
  rsiOversoldMax: number;
  useRsiFilter: boolean;
  tpMode: SwingBacktestTpMode;
  fixedTpPct: number;
  slMode: SwingBacktestSlMode;
  fixedSlPct: number;
  lookbackBars: number;
}

export interface SwingBacktestTrade {
  id: number;
  direction?: SwingTradeDirection;
  entryTimestamp: number;
  exitTimestamp: number;
  entryPrice: number;
  exitPrice: number;
  targetPrice: number;
  stopLossPrice: number;
  fib618AtEntry: number;
  fib786AtEntry: number;
  retracementAtEntry: number;
  stochKAtEntry: number;
  stochDAtEntry: number;
  rsi14AtEntry: number;
  outcome: 'WIN' | 'LOSS' | 'OPEN';
  pnlPct: number;
  maxFavorablePct: number;
  maxAdversePct: number;
  holdHours: number;
}

export interface SwingBacktestEquityPoint {
  timestamp: number;
  dateLabel: string;
  equityPct: number;
  drawdownPct: number;
  tradeIndex: number;
}

export interface SwingBacktestResponse {
  symbol: string;
  timeframe: '1h' | '4h';
  sourceExchange: string;
  daysTested: number;
  candlesTested: number;
  dateRangeStart: string;
  dateRangeEnd: string;
  params: SwingBacktestParams;
  totalSignals: number;
  closedTrades: number;
  wins: number;
  losses: number;
  openTrades: number;
  winRatePct: number;
  avgReturnPct: number;
  avgWinPct: number;
  avgLossPct: number;
  cumulativeReturnPct: number;
  profitFactor: number;
  maxDrawdownPct: number;
  expectancyPct: number;
  avgHoldHours: number;
  buyAndHoldPct: number;
  equityCurve: SwingBacktestEquityPoint[];
  trades: SwingBacktestTrade[];
  generatedAt: string;
}

export interface TrendingTickerResponse {
  tokens: SolanaTokenMarket[];
  updatedAt: string;
  nextUpdateAt: string;
  intervalMs: number;
  cached?: boolean;
  sourceSummary?: string;
}

export type XCryptoSourceCategory =
  | 'X News Wire'
  | 'X On-Chain & Whale'
  | 'X Community & Ecosystem'
  | 'Developer Updates'
  | 'Crypto Media'
  | 'Google News';

export interface XCryptoSourceAccountMeta {
  handle: string;
  label: string;
  category: Exclude<XCryptoSourceCategory, 'Crypto Media' | 'Google News' | 'Developer Updates'>;
  description: string;
  xUrl: string;
  postCount?: number;
}

export interface CoinNewsFeedItem {
  id: string;
  coinSymbol: string;
  platform: 'X (Twitter)' | 'Google News' | 'Crypto Media' | 'Developer Updates';
  sourceName: string;
  sourceHandle?: string;
  sourceCategory?: XCryptoSourceCategory;
  xProfileUrl?: string;
  matchedCoins?: string[];
  title: string;
  summary: string;
  fullSummary?: string;
  keyPoints?: string[];
  priceImpactNote?: string;
  sentiment: 'Bullish' | 'Bearish' | 'Neutral';
  publishedAt: string;
  url: string;
}

export interface Layer1InterestSummary {
  symbol: string;
  name: string;
  priceUsd: number;
  priceChange24h: number;
  volume24hUsd: number;
  interestScore: number;
  interestLabel: 'Very High' | 'High' | 'Moderate' | 'Quiet';
  sentiment: 'Bullish' | 'Bearish' | 'Neutral';
  newsMentionsCount: number;
  isTrendingCoinGecko: boolean;
  topHeadline?: string;
  topSummary?: string;
  whyMovingNote?: string;
  topHeadlineUrl?: string;
  xSearchUrl: string;
  googleSearchUrl: string;
}

export interface CoinNewsMarketContext {
  priceUsd?: number;
  priceChange1h?: number;
  priceChange24h?: number;
  volume24h?: number;
  liquidityUsd?: number;
  buyRatio1h?: number;
  txCount1h?: number;
  chainLabel?: string;
}

export interface CoinAndLayer1NewsResponse {
  coin: {
    symbol: string;
    name: string;
    mint?: string;
    chainId?: string;
    interestScore: number;
    interestLabel: 'Very High' | 'High' | 'Moderate' | 'Quiet';
    sentiment: 'Bullish' | 'Bearish' | 'Neutral';
    whyMovingSummary?: string;
    catalysts?: string[];
    marketContext?: CoinNewsMarketContext;
    xBuzzSummary: string;
    googleNewsSummary: string;
    xSearchUrl: string;
    googleNewsUrl: string;
    officialXUrl?: string | null;
    items: CoinNewsFeedItem[];
  };
  layer1: {
    coins: Layer1InterestSummary[];
    items: CoinNewsFeedItem[];
    totalCollected?: number;
    hasMore?: boolean;
    fearGreedIndex?: {
      value: number;
      classification: string;
    } | null;
  };
  allCoinsWire?: {
    items: CoinNewsFeedItem[];
    coinsCovered: string[];
    xAccounts: XCryptoSourceAccountMeta[];
    totalXPosts: number;
    totalDevUpdates?: number;
    totalCollected?: number;
    sourcesCount?: number;
    archiveSize?: number;
    hasMore?: boolean;
    nextOffset?: number;
  };
  archiveMeta?: {
    archiveSize: number;
    archiveVersion?: number;
    totalXPosts: number;
    totalDevUpdates?: number;
    sourcesCount: number;
    coinArchiveCount: number;
    newAddedCount?: number;
    rssRefreshedAt: string;
  };
  groundingSources: Array<{ title: string; url: string }>;
  engine: 'gemini-search-grounding' | 'live-google-x-rss';
  warning?: string;
  updatedAt: string;
  nextUpdateAt: string;
  intervalMs: number;
  cached?: boolean;
}

export interface NewsFeedPageResponse {
  items: CoinNewsFeedItem[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  nextOffset: number | null;
  archiveSize: number;
  archiveVersion?: number;
  totalXPosts: number;
  totalDevUpdates?: number;
  sourcesCount: number;
  countsByPlatform: {
    all: number;
    x: number;
    dev: number;
    media: number;
    google: number;
  };
  updatedAt: string;
}

export interface NewsSyncResponse {
  ok: boolean;
  addedCount: number;
  archiveSize: number;
  archiveVersion?: number;
  totalXPosts: number;
  totalDevUpdates?: number;
  sourcesCount: number;
  coinsCovered: string[];
  xAccounts: XCryptoSourceAccountMeta[];
  updatedAt: string;
}

export interface NewsStreamEventPayload {
  archiveVersion: number;
  archiveSize: number;
  totalXPosts: number;
  totalDevUpdates: number;
  sourcesCount: number;
  addedCount?: number;
  items?: CoinNewsFeedItem[];
  updatedAt: string;
}

export type WhaleHeatmapWindow = '5m' | '15m' | '1h';

export interface WhaleHeatmapTradeEvent {
  txHash: string;
  walletAddress: string;
  kind: 'buy' | 'sell';
  usdValue: number;
  timestamp: string;
  explorerUrl: string;
}

export interface WhaleHeatmapWalletSummary {
  walletAddress: string;
  buyCount: number;
  sellCount: number;
  txCount: number;
  totalBuyUsd: number;
  totalSellUsd: number;
  netFlowUsd: number;
  lastTradeAt: string;
  dominantSide: 'buy' | 'sell' | 'mixed';
  explorerUrl: string;
}

export interface WhaleHeatmapCluster {
  id: string;
  chainId: string;
  mint: string;
  pairAddress: string;
  symbol: string;
  name: string;
  dexId: string;
  priceUsd: number;
  priceChange5m: number;
  priceChange1h: number;
  liquidityUsd: number;
  volume24h: number;
  clusterHeatScore: number;
  frequencyTier: 'Extreme' | 'High' | 'Active' | 'Moderate';
  dominantBias: 'buy' | 'sell' | 'balanced';
  whaleBuyCount: number;
  whaleSellCount: number;
  totalWhaleTxCount: number;
  txPerMinute: number;
  uniqueWhalesCount: number;
  totalBuyUsd: number;
  totalSellUsd: number;
  totalVolumeUsd: number;
  netFlowUsd: number;
  buyDominancePct: number;
  lastEventAt: string;
  tradeUrl: string;
  dexUrl: string;
  topWallets: WhaleHeatmapWalletSummary[];
  recentEvents: WhaleHeatmapTradeEvent[];
}

export interface WhaleHeatmapChainSummary {
  chainId: string;
  clusterCount: number;
  totalBuyCount: number;
  totalSellCount: number;
  totalVolumeUsd: number;
  netFlowUsd: number;
  hottestSymbol?: string;
}

export interface WhaleHeatmapResponse {
  window: WhaleHeatmapWindow;
  activeChain: string;
  totalClusters: number;
  totalEvents: number;
  totalWhaleVolumeUsd: number;
  clusters: WhaleHeatmapCluster[];
  chainSummaries: WhaleHeatmapChainSummary[];
  hotFeed: Array<
    WhaleHeatmapTradeEvent & {
      chainId: string;
      symbol: string;
      mint: string;
      pairAddress: string;
    }
  >;
  updatedAt: string;
  cached?: boolean;
}

export type WhaleDeepOriginType =
  | 'repeat_buyer'
  | 'pre_window_buy'
  | 'transfer_or_airdrop'
  | 'window_buy'
  | 'unknown';

export type WhaleDeepDumpRiskTier =
  | 'exited'
  | 'critical'
  | 'high'
  | 'moderate'
  | 'low'
  | 'unknown';

export interface WhaleDeepPositionItem {
  walletAddress: string;
  remainingTokens?: number;
  remainingUsd?: number;
  remainingSupplyPct?: number;
  soldVsHeldPct?: number;
  totalHistoryBuyCount: number;
  totalHistorySellCount: number;
  totalHistoryBuyTokens: number;
  totalHistorySellTokens: number;
  totalHistoryBuyUsd: number;
  totalHistorySellUsd: number;
  historyIncomingTransfers: number;
  firstSeenAt?: string;
  lastSeenAt?: string;
  effectiveBuyCount: number;
  isRepeatBuyer: boolean;
  isSeller: boolean;
  originType: WhaleDeepOriginType;
  originLabel: string;
  sellAllImpactPct: number;
  estimatedPostDumpPriceUsd?: number;
  dumpRiskTier: WhaleDeepDumpRiskTier;
  dataSource: 'blockscout_onchain' | 'evm_rpc' | 'solana_rpc' | 'unavailable';
}

export interface WhaleDeepPositionsResponse {
  chainId: string;
  pairAddress: string;
  tokenMint: string;
  spotPriceUsd: number;
  liquidityUsd: number;
  totalSupply?: number;
  positions: WhaleDeepPositionItem[];
  summary: {
    analyzedCount: number;
    sellersWithRemainingCount: number;
    sellersExitedCount: number;
    repeatBuyersCount: number;
    combinedSellerRemainingUsd: number;
    combinedSellerRemainingSupplyPct: number;
    combinedSellerSellAllImpactPct: number;
    combinedRepeatBuyerRemainingUsd: number;
    combinedRepeatBuyerRemainingSupplyPct: number;
    combinedRepeatBuyerSellAllImpactPct: number;
    combinedAllFlaggedRemainingUsd: number;
    combinedAllFlaggedImpactPct: number;
  };
  fetchedAt: string;
}
