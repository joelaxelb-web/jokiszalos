export interface OrchestratorEnv {
  SENTIMENT_KV: KVNamespace;
  PRIMARY_LLM_URL: string;
  PRIMARY_LLM_KEY: string;
  PRIMARY_LLM_MODEL: string;
  FALLBACK_LLM_URL: string;
  FALLBACK_LLM_KEY: string;
  FALLBACK_LLM_MODEL: string;
}

export interface AltcoinSentimentPayload {
  symbol: string;
  sentimentLabel:
    | 'strongly_bullish'
    | 'bullish'
    | 'neutral'
    | 'bearish'
    | 'strongly_bearish';
  sentimentScore: number;
  whalePressure: 'accumulation' | 'distribution' | 'balanced';
  fibZone:
    | 'below_618'
    | 'golden_pocket_500_618'
    | 'mid_382_500'
    | 'above_382'
    | 'extension_1272';
  confidence: number;
  keyDrivers: string[];
  invalidationNote: string;
}

export interface OrchestratedResult {
  data: AltcoinSentimentPayload;
  providerUsed: 'primary' | 'fallback';
  latencyMs: number;
  totalTokens: number;
}

export const ALTCOIN_SENTIMENT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'symbol',
    'sentimentLabel',
    'sentimentScore',
    'whalePressure',
    'fibZone',
    'confidence',
    'keyDrivers',
    'invalidationNote',
  ],
  properties: {
    symbol: { type: 'string', minLength: 2, maxLength: 12 },
    sentimentLabel: {
      type: 'string',
      enum: ['strongly_bullish', 'bullish', 'neutral', 'bearish', 'strongly_bearish'],
    },
    sentimentScore: { type: 'number', minimum: -1, maximum: 1 },
    whalePressure: { type: 'string', enum: ['accumulation', 'distribution', 'balanced'] },
    fibZone: {
      type: 'string',
      enum: ['below_618', 'golden_pocket_500_618', 'mid_382_500', 'above_382', 'extension_1272'],
    },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
    keyDrivers: {
      type: 'array',
      minItems: 1,
      maxItems: 3,
      items: { type: 'string', minLength: 8, maxLength: 110 },
    },
    invalidationNote: { type: 'string', minLength: 10, maxLength: 160 },
  },
} as const;

interface ProviderTarget {
  name: 'primary' | 'fallback';
  url: string;
  apiKey: string;
  model: string;
}

const VALID_LABELS = new Set([
  'strongly_bullish',
  'bullish',
  'neutral',
  'bearish',
  'strongly_bearish',
]);
const VALID_PRESSURE = new Set(['accumulation', 'distribution', 'balanced']);
const VALID_ZONES = new Set([
  'below_618',
  'golden_pocket_500_618',
  'mid_382_500',
  'above_382',
  'extension_1272',
]);

function assertSentimentPayload(raw: unknown, expectedSymbol: string): AltcoinSentimentPayload {
  if (!raw || typeof raw !== 'object') throw new Error('Expected JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.symbol !== 'string' || o.symbol.toUpperCase() !== expectedSymbol) {
    throw new Error(`Symbol mismatch: expected ${expectedSymbol}`);
  }
  if (typeof o.sentimentLabel !== 'string' || !VALID_LABELS.has(o.sentimentLabel)) {
    throw new Error('Invalid sentimentLabel');
  }
  if (
    typeof o.sentimentScore !== 'number' ||
    !Number.isFinite(o.sentimentScore) ||
    o.sentimentScore < -1 ||
    o.sentimentScore > 1
  ) {
    throw new Error('sentimentScore must be between -1 and 1');
  }
  if (typeof o.whalePressure !== 'string' || !VALID_PRESSURE.has(o.whalePressure)) {
    throw new Error('Invalid whalePressure');
  }
  if (typeof o.fibZone !== 'string' || !VALID_ZONES.has(o.fibZone)) {
    throw new Error('Invalid fibZone');
  }
  if (
    typeof o.confidence !== 'number' ||
    !Number.isFinite(o.confidence) ||
    o.confidence < 0 ||
    o.confidence > 1
  ) {
    throw new Error('confidence must be between 0 and 1');
  }
  if (
    !Array.isArray(o.keyDrivers) ||
    o.keyDrivers.length < 1 ||
    o.keyDrivers.length > 3 ||
    !o.keyDrivers.every((d) => typeof d === 'string' && d.trim().length >= 8 && d.length <= 110)
  ) {
    throw new Error('keyDrivers must contain 1-3 strings (8-110 chars)');
  }
  if (
    typeof o.invalidationNote !== 'string' ||
    o.invalidationNote.trim().length < 10 ||
    o.invalidationNote.length > 160
  ) {
    throw new Error('invalidationNote must be 10-160 chars');
  }

  return {
    symbol: expectedSymbol,
    sentimentLabel: o.sentimentLabel as AltcoinSentimentPayload['sentimentLabel'],
    sentimentScore: Math.round(o.sentimentScore * 1000) / 1000,
    whalePressure: o.whalePressure as AltcoinSentimentPayload['whalePressure'],
    fibZone: o.fibZone as AltcoinSentimentPayload['fibZone'],
    confidence: Math.round(o.confidence * 1000) / 1000,
    keyDrivers: o.keyDrivers.map((d) => d.trim()),
    invalidationNote: o.invalidationNote.trim(),
  };
}

async function invokeProvider(
  target: ProviderTarget,
  symbol: string,
  context: Record<string, unknown>
): Promise<{ content: string; totalTokens: number; latencyMs: number }> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(target.url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${target.apiKey}`,
      },
      body: JSON.stringify({
        model: target.model,
        temperature: 0.1,
        max_tokens: 350,
        messages: [
          {
            role: 'system',
            content:
              'Classify read-only altcoin sentiment strictly from the supplied on-chain and Fibonacci snapshot.',
          },
          { role: 'user', content: JSON.stringify({ symbol, ...context }) },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'altcoin_sentiment',
            strict: true,
            schema: ALTCOIN_SENTIMENT_SCHEMA,
          },
        },
      }),
    });
    if (!res.ok) throw new Error(`${target.name} HTTP ${res.status}`);
    const body = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { total_tokens?: number };
    };
    const content = body.choices?.[0]?.message?.content;
    if (!content) throw new Error(`${target.name} returned empty content`);
    return {
      content,
      totalTokens: Number(body.usage?.total_tokens ?? 0),
      latencyMs: Date.now() - started,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function orchestrateAltcoinSentiment(
  symbol: string,
  context: Record<string, unknown>,
  env: OrchestratorEnv
): Promise<OrchestratedResult> {
  const normalized = symbol.toUpperCase();
  const primaryOpen = await env.SENTIMENT_KV.get('cb:primary:open');
  const providers: ProviderTarget[] = [
    ...(primaryOpen
      ? []
      : [
          {
            name: 'primary' as const,
            url: env.PRIMARY_LLM_URL,
            apiKey: env.PRIMARY_LLM_KEY,
            model: env.PRIMARY_LLM_MODEL,
          },
        ]),
    {
      name: 'fallback' as const,
      url: env.FALLBACK_LLM_URL,
      apiKey: env.FALLBACK_LLM_KEY,
      model: env.FALLBACK_LLM_MODEL,
    },
  ];

  let lastErr: unknown;
  for (const provider of providers) {
    try {
      const res = await invokeProvider(provider, normalized, context);
      const data = assertSentimentPayload(JSON.parse(res.content), normalized);
      if (provider.name === 'primary') {
        await env.SENTIMENT_KV.delete('cb:primary:fails');
      }
      return {
        data,
        providerUsed: provider.name,
        latencyMs: res.latencyMs,
        totalTokens: res.totalTokens,
      };
    } catch (err) {
      lastErr = err;
      if (provider.name === 'primary') {
        const fails = Number((await env.SENTIMENT_KV.get('cb:primary:fails')) || '0') + 1;
        await env.SENTIMENT_KV.put('cb:primary:fails', String(fails), { expirationTtl: 600 });
        if (fails >= 3) {
          await env.SENTIMENT_KV.put('cb:primary:open', '1', { expirationTtl: 300 });
        }
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('All LLM providers failed');
}

export async function orchestrateStructuredCompletion(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  schemaName: string,
  schema: Record<string, unknown>,
  env: OrchestratorEnv
): Promise<{ content: string; providerUsed: 'primary' | 'fallback'; totalTokens: number; latencyMs: number }> {
  const primaryOpen = await env.SENTIMENT_KV.get('cb:primary:open');
  const providers: ProviderTarget[] = [
    ...(primaryOpen
      ? []
      : [
          {
            name: 'primary' as const,
            url: env.PRIMARY_LLM_URL,
            apiKey: env.PRIMARY_LLM_KEY,
            model: env.PRIMARY_LLM_MODEL,
          },
        ]),
    ...(env.FALLBACK_LLM_URL && env.FALLBACK_LLM_KEY
      ? [
          {
            name: 'fallback' as const,
            url: env.FALLBACK_LLM_URL,
            apiKey: env.FALLBACK_LLM_KEY,
            model: env.FALLBACK_LLM_MODEL,
          },
        ]
      : []),
  ];

  if (providers.length === 0) {
    throw new Error('No LLM provider available (primary circuit open and fallback unconfigured)');
  }

  let lastErr: unknown;
  for (const provider of providers) {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(provider.url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${provider.apiKey}`,
        },
        body: JSON.stringify({
          model: provider.model,
          temperature: 0.1,
          max_tokens: 350,
          messages,
          response_format: {
            type: 'json_schema',
            json_schema: { name: schemaName, strict: true, schema },
          },
        }),
      });
      if (!res.ok) throw new Error(`${provider.name} HTTP ${res.status}`);
      const body = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { total_tokens?: number };
      };
      const content = body.choices?.[0]?.message?.content;
      if (!content) throw new Error(`${provider.name} returned empty content`);
      if (provider.name === 'primary') {
        await env.SENTIMENT_KV.delete('cb:primary:fails');
      }
      return {
        content,
        providerUsed: provider.name,
        totalTokens: Number(body.usage?.total_tokens ?? 0),
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      lastErr = err;
      if (provider.name === 'primary') {
        const fails = Number((await env.SENTIMENT_KV.get('cb:primary:fails')) || '0') + 1;
        await env.SENTIMENT_KV.put('cb:primary:fails', String(fails), { expirationTtl: 600 });
        if (fails >= 3) {
          await env.SENTIMENT_KV.put('cb:primary:open', '1', { expirationTtl: 300 });
        }
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('All LLM providers failed');
}

