-- Quenvora Closed-Loop Calibration Pipeline Schema (Cloudflare D1)

CREATE TABLE IF NOT EXISTS signal_ledger (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  regime TEXT NOT NULL,                -- 'trend_up' | 'trend_down' | 'range'
  bias TEXT NOT NULL,                  -- 'bullish' | 'bearish'
  confidence REAL NOT NULL,            -- 0.0 - 1.0 (calibrated)
  whale_score REAL NOT NULL,
  sentiment_score REAL NOT NULL,
  fib_score REAL NOT NULL,
  entry_price REAL NOT NULL,
  tp_price REAL NOT NULL,
  invalidation_price REAL NOT NULL,
  config_version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN', -- 'OPEN' | 'WIN' | 'LOSS' | 'EXPIRED'
  net_return_pct REAL,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_ledger_status ON signal_ledger(status, created_at);
CREATE INDEX IF NOT EXISTS idx_ledger_regime ON signal_ledger(regime, config_version, status);
CREATE INDEX IF NOT EXISTS idx_ledger_resolved ON signal_ledger(resolved_at, status, config_version, symbol);

CREATE TABLE IF NOT EXISTS model_configs (
  version TEXT PRIMARY KEY,
  stage TEXT NOT NULL,                 -- 'ACTIVE' | 'SHADOW' | 'ARCHIVED'
  weights_json TEXT NOT NULL,          -- feature weights per regime
  min_confidence REAL NOT NULL,
  lessons_json TEXT NOT NULL,          -- per-regime RAG cautions & strengths
  sample_size INTEGER NOT NULL DEFAULT 0,
  win_rate REAL,
  expectancy_pct REAL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS token_interest (
  symbol TEXT PRIMARY KEY,
  is_core INTEGER NOT NULL DEFAULT 0,
  decayed_score REAL NOT NULL DEFAULT 0,
  unique_hits_window INTEGER NOT NULL DEFAULT 0,
  tier TEXT NOT NULL DEFAULT 'T3',     -- 'T0' | 'T1' | 'T2' | 'T3'
  last_hit_at INTEGER NOT NULL,
  last_decay_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_interest_tier ON token_interest(tier, decayed_score DESC);

-- Seed baseline active config (idempotent)
INSERT OR IGNORE INTO model_configs (
  version, stage, weights_json, min_confidence, lessons_json, sample_size, created_at
) VALUES (
  'seed-v1',
  'ACTIVE',
  '{"trend_up":{"whale":0.35,"sentiment":0.3,"fib":0.35},"trend_down":{"whale":0.35,"sentiment":0.25,"fib":0.4},"range":{"whale":0.3,"sentiment":0.25,"fib":0.45}}',
  0.65,
  '{"trend_up":[],"trend_down":[],"range":[]}',
  0,
  strftime('%s', 'now') * 1000
);

-- Seed Core T0 anchor tokens (idempotent)
INSERT OR IGNORE INTO token_interest (symbol, is_core, decayed_score, unique_hits_window, tier, last_hit_at, last_decay_at) VALUES
  ('SOL', 1, 100, 0, 'T0', strftime('%s', 'now') * 1000, strftime('%s', 'now') * 1000),
  ('ETH', 1, 100, 0, 'T0', strftime('%s', 'now') * 1000, strftime('%s', 'now') * 1000),
  ('ARB', 1, 100, 0, 'T0', strftime('%s', 'now') * 1000, strftime('%s', 'now') * 1000),
  ('SUI', 1, 100, 0, 'T0', strftime('%s', 'now') * 1000, strftime('%s', 'now') * 1000);
