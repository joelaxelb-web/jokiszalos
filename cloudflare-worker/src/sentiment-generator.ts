import { orchestrateStructuredCompletion } from './ai-orchestrator';

export interface SentimentEnv {
  DB: D1Database;
  SENTIMENT_KV: KVNamespace;
  LLM_API_URL: string;
  LLM_API_KEY: string;
  LLM_MODEL: string;
  FALLBACK_LLM_URL?: string;
  FALLBACK_LLM_KEY?: string;
  FALLBACK_LLM_MODEL?: string;
}

export type Regime = 'trend_up' | 'trend_down' | 'range';
export type Bias = 'bullish' | 'bearish' | 'neutral';
export type FibAnchor = 'r382' | 'r500' | 'r618' | 'ext1272';

export interface BaitSummaryContext {
  baitRisk: number;
  verdict: 'clean_flow' | 'caution_crowded' | 'likely_exit_liquidity';
  nearestFibKey: string;
  fibDistancePct: number;
  reasons: string[];
}

export interface MarketSnapshot {
  symbol: string;
  price: number;
  change24hPct: number;
  volume24hUsd: number;
  regime: Regime;
  lastWhaleTx: string;
  whaleNetFlowUsd: number;
  fibLevels: Record<FibAnchor, number>;
  headlines: string[];
  bait?: BaitSummaryContext | null;
}

export interface ActiveConfig {
  version: string;
  weights: Record<Regime, { whale: number; sentiment: number; fib: number }>;
  minConfidence: number;
  lessons: string[] | Partial<Record<Regime, string[]>>;
}

interface RawSentimentOutput {
  bias: Bias;
  fibAnchor: FibAnchor;
  whaleScore: number;
  sentimentScore: number;
  fibScore: number;
  entryPrice: number;
  tpPrice: number;
  invalidationPrice: number;
  summary: string;
  riskNote: string;
}

export interface GeneratedSentiment extends RawSentimentOutput {
  symbol: string;
  regime: Regime;
  confidence: number;
  riskRewardRatio: number | null;
  signalState: 'ACTIVE_SETUP' | 'WATCH';
  configVersion: string;
  ledgerId: string | null;
  generatedAt: number;
}

export const SENTIMENT_FIB_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'bias',
    'fibAnchor',
    'whaleScore',
    'sentimentScore',
    'fibScore',
    'entryPrice',
    'tpPrice',
    'invalidationPrice',
    'summary',
    'riskNote',
  ],
  properties: {
    bias: { type: 'string', enum: ['bullish', 'bearish', 'neutral'] },
    fibAnchor: { type: 'string', enum: ['r382', 'r500', 'r618', 'ext1272'] },
    whaleScore: { type: 'number', minimum: 0, maximum: 1 },
    sentimentScore: { type: 'number', minimum: 0, maximum: 1 },
    fibScore: { type: 'number', minimum: 0, maximum: 1 },
    entryPrice: { type: 'number', exclusiveMinimum: 0 },
    tpPrice: { type: 'number', exclusiveMinimum: 0 },
    invalidationPrice: { type: 'number', exclusiveMinimum: 0 },
    summary: { type: 'string', minLength: 20, maxLength: 280 },
    riskNote: { type: 'string', minLength: 10, maxLength: 180 },
  },
} as const;

const FIB_ANCHORS = new Set<FibAnchor>(['r382', 'r500', 'r618', 'ext1272']);
const MAX_ANCHOR_DRIFT = 0.015;
const MIN_RISK_REWARD = 1.2;

const round3 = (n: number): number => Math.round(n * 1000) / 1000;
const isUnit = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
const isPos = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0;

export function validateWithFibRules(
  raw: unknown,
  snapshot: MarketSnapshot
): { output: RawSentimentOutput; rr: number | null } {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Payload must be a JSON object');
  }
  const o = raw as Record<string, unknown>;

  if (o.bias !== 'bullish' && o.bias !== 'bearish' && o.bias !== 'neutral') {
    throw new Error('Invalid bias');
  }
  if (typeof o.fibAnchor !== 'string' || !FIB_ANCHORS.has(o.fibAnchor as FibAnchor)) {
    throw new Error('Invalid fibAnchor');
  }
  if (!isUnit(o.whaleScore) || !isUnit(o.sentimentScore) || !isUnit(o.fibScore)) {
    throw new Error('Scores must be between 0 and 1');
  }
  if (!isPos(o.entryPrice) || !isPos(o.tpPrice) || !isPos(o.invalidationPrice)) {
    throw new Error('Prices must be positive numbers');
  }
  if (typeof o.summary !== 'string' || o.summary.trim().length < 20 || o.summary.length > 280) {
    throw new Error('Summary must be 20-280 chars');
  }
  if (typeof o.riskNote !== 'string' || o.riskNote.trim().length < 10 || o.riskNote.length > 180) {
    throw new Error('riskNote must be 10-180 chars');
  }

  const anchor = o.fibAnchor as FibAnchor;
  const anchorPrice = snapshot.fibLevels[anchor];
  let rr: number | null = null;

  if (o.bias !== 'neutral') {
    const drift = Math.abs(o.entryPrice - anchorPrice) / anchorPrice;
    if (drift > MAX_ANCHOR_DRIFT) {
      throw new Error(
        `entryPrice (${o.entryPrice}) drifts ${(drift * 100).toFixed(2)}% from ${anchor} (${anchorPrice})`
      );
    }

    if (o.bias === 'bullish') {
      if (!(o.invalidationPrice < o.entryPrice && o.entryPrice < o.tpPrice)) {
        throw new Error('Bullish requires invalidationPrice < entryPrice < tpPrice');
      }
      rr = (o.tpPrice - o.entryPrice) / (o.entryPrice - o.invalidationPrice);
    } else {
      if (!(o.tpPrice < o.entryPrice && o.entryPrice < o.invalidationPrice)) {
        throw new Error('Bearish requires tpPrice < entryPrice < invalidationPrice');
      }
      rr = (o.entryPrice - o.tpPrice) / (o.invalidationPrice - o.entryPrice);
    }

    if (rr < MIN_RISK_REWARD) {
      throw new Error(`Risk-to-reward ${rr.toFixed(2)} is below ${MIN_RISK_REWARD}`);
    }
  }

  return {
    output: {
      bias: o.bias,
      fibAnchor: anchor,
      whaleScore: round3(o.whaleScore),
      sentimentScore: round3(o.sentimentScore),
      fibScore: round3(o.fibScore),
      entryPrice: o.entryPrice,
      tpPrice: o.tpPrice,
      invalidationPrice: o.invalidationPrice,
      summary: o.summary.trim(),
      riskNote: o.riskNote.trim(),
    },
    rr: rr === null ? null : Math.round(rr * 100) / 100,
  };
}

async function callStructuredModel(
  env: SentimentEnv,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(env.LLM_API_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${env.LLM_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.LLM_MODEL,
        temperature: 0.1,
        max_tokens: 350,
        messages,
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'quenvora_sentiment_fib',
            strict: true,
            schema: SENTIMENT_FIB_SCHEMA,
          },
        },
      }),
    });
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('Empty model response');
    return content;
  } finally {
    clearTimeout(timer);
  }
}

export async function generateSentimentJSON(
  symbol: string,
  snapshot: MarketSnapshot,
  env: SentimentEnv
): Promise<GeneratedSentiment> {
  const config = (await env.SENTIMENT_KV.get<ActiveConfig>('config:active', 'json')) ?? {
    version: 'seed-v1',
    weights: {
      trend_up: { whale: 0.35, sentiment: 0.3, fib: 0.35 },
      trend_down: { whale: 0.35, sentiment: 0.25, fib: 0.4 },
      range: { whale: 0.3, sentiment: 0.25, fib: 0.45 },
    },
    minConfidence: 0.65,
    lessons: [],
  };

  const regimeLessons = Array.isArray(config.lessons)
    ? config.lessons
    : config.lessons && typeof config.lessons === 'object'
    ? config.lessons[snapshot.regime] ?? []
    : [];

  const lessonsBlock =
    regimeLessons.length > 0
      ? regimeLessons.slice(0, 6).map((l) => `- ${l}`).join('\n')
      : '- No historical warnings yet.';

  const baitNote = snapshot.bait
    ? `Bait-Risk Detector: ${snapshot.bait.verdict} (score ${snapshot.bait.baitRisk}, ${snapshot.bait.fibDistancePct}% from ${snapshot.bait.nearestFibKey}). Lower confidence if exit liquidity is suspected.`
    : 'Bait-Risk Detector: unavailable.';

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    {
      role: 'system',
      content: [
        "You are Quenvora's read-only altcoin analyst.",
        'Anchor entryPrice within 1.5% of the chosen fibAnchor from snapshot.fibLevels.',
        'Ensure risk-to-reward >= 1.2 for bullish or bearish setups; otherwise output neutral.',
        baitNote,
        'Calibrated regime notes:',
        lessonsBlock,
      ].join('\n'),
    },
    {
      role: 'user',
      content: JSON.stringify({
        symbol,
        regime: snapshot.regime,
        price: snapshot.price,
        change24hPct: snapshot.change24hPct,
        volume24hUsd: snapshot.volume24hUsd,
        whaleNetFlowUsd: snapshot.whaleNetFlowUsd,
        fibLevels: snapshot.fibLevels,
        bait: snapshot.bait ?? null,
        headlines: snapshot.headlines.slice(0, 5),
      }),
    },
  ];

  let validated: { output: RawSentimentOutput; rr: number | null } | null = null;
  let lastError = 'Unknown validation error';

  for (let attempt = 0; attempt < 2; attempt++) {
    const rawText =
      env.FALLBACK_LLM_URL && env.FALLBACK_LLM_KEY
        ? (
            await orchestrateStructuredCompletion(
              messages,
              'quenvora_sentiment_fib',
              SENTIMENT_FIB_SCHEMA as unknown as Record<string, unknown>,
              {
                SENTIMENT_KV: env.SENTIMENT_KV,
                PRIMARY_LLM_URL: env.LLM_API_URL,
                PRIMARY_LLM_KEY: env.LLM_API_KEY,
                PRIMARY_LLM_MODEL: env.LLM_MODEL,
                FALLBACK_LLM_URL: env.FALLBACK_LLM_URL,
                FALLBACK_LLM_KEY: env.FALLBACK_LLM_KEY,
                FALLBACK_LLM_MODEL: env.FALLBACK_LLM_MODEL || env.LLM_MODEL,
              }
            )
          ).content
        : await callStructuredModel(env, messages);
    try {
      validated = validateWithFibRules(JSON.parse(rawText), snapshot);
      break;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      messages.push(
        { role: 'assistant', content: rawText },
        {
          role: 'user',
          content: `Validation failed: ${lastError}. Fix the JSON strictly against snapshot.fibLevels.`,
        }
      );
    }
  }

  if (!validated) {
    throw new Error(`Sentiment output rejected after repair pass: ${lastError}`);
  }

  const w = config.weights[snapshot.regime];
  const rawConfidence =
    validated.output.whaleScore * w.whale +
    validated.output.sentimentScore * w.sentiment +
    validated.output.fibScore * w.fib;
  const baitPenalty =
    snapshot.bait?.verdict === 'likely_exit_liquidity'
      ? 0.8
      : snapshot.bait?.verdict === 'caution_crowded'
      ? 0.9
      : 1;
  const confidence = round3(Math.max(0, Math.min(1, rawConfidence * baitPenalty)));
  const isSetup = validated.output.bias !== 'neutral' && confidence >= config.minConfidence;
  const now = Date.now();
  let ledgerId: string | null = null;

  if (isSetup) {
    ledgerId = `${symbol}-${now}-${crypto.randomUUID().slice(0, 8)}`;
    await env.DB.prepare(
      `INSERT INTO signal_ledger (
         id, symbol, regime, bias, confidence,
         whale_score, sentiment_score, fib_score,
         entry_price, tp_price, invalidation_price,
         config_version, status, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)`
    )
      .bind(
        ledgerId,
        symbol,
        snapshot.regime,
        validated.output.bias,
        confidence,
        validated.output.whaleScore,
        validated.output.sentimentScore,
        validated.output.fibScore,
        validated.output.entryPrice,
        validated.output.tpPrice,
        validated.output.invalidationPrice,
        config.version,
        now
      )
      .run();
  }

  return {
    ...validated.output,
    symbol,
    regime: snapshot.regime,
    confidence,
    riskRewardRatio: validated.rr,
    signalState: isSetup ? 'ACTIVE_SETUP' : 'WATCH',
    configVersion: config.version,
    ledgerId,
    generatedAt: now,
  };
}
