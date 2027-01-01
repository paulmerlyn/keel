-- Fundamentals cache and AI-1 review reasons.
--
-- Step 7 adds a local cache of SEC companyfacts XBRL so AI-1 can classify from
-- computed facts instead of ticker memory. The cache is auditable data with a
-- fetched-at timestamp and a source, not a Redis-style cache.
--
-- The review queue also gains reasons for the deterministic review forcing
-- that Step 7 introduces: a data gap, stale fundamentals or price, a P/E near
-- the configured ceiling, negative or distorted earnings, and a foreign filer.
--
-- SQLite cannot alter a CHECK constraint in place, so the queue is rebuilt.

CREATE TABLE IF NOT EXISTS fundamentals (
  ticker TEXT PRIMARY KEY REFERENCES instruments(ticker),
  cik TEXT,
  source TEXT NOT NULL CHECK (source IN ('sec','demo')),
  form_type TEXT,
  period_end TEXT,
  is_foreign_filer INTEGER NOT NULL DEFAULT 0 CHECK (is_foreign_filer IN (0,1)),
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  fetched_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fundamentals_fetched ON fundamentals(fetched_at);

PRAGMA foreign_keys = OFF;

CREATE TABLE classification_review_queue_new (
  review_id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL REFERENCES datasets(dataset_id),
  ticker TEXT NOT NULL REFERENCES instruments(ticker),
  status TEXT NOT NULL CHECK (status IN ('open','resolved','dismissed','superseded')),
  reason TEXT NOT NULL CHECK (reason IN (
    'low_confidence','invalid_ai_output','ai_unavailable','ambiguous_instrument',
    'rule_conflict','data_gap','stale_data','pe_near_ceiling','negative_earnings',
    'foreign_filer'
  )),
  current_bucket_id TEXT NOT NULL,
  ai_suggestion_bucket_id TEXT,
  confidence REAL CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  auto_accept_threshold REAL NOT NULL CHECK (auto_accept_threshold >= 0 AND auto_accept_threshold <= 1),
  evidence_json TEXT NOT NULL DEFAULT '[]',
  counter_evidence_json TEXT NOT NULL DEFAULT '[]',
  ai_call_id TEXT REFERENCES ai_calls(ai_call_id),
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  resolved_by_override_id TEXT
);

INSERT INTO classification_review_queue_new(
  review_id, dataset_id, ticker, status, reason, current_bucket_id,
  ai_suggestion_bucket_id, confidence, auto_accept_threshold,
  evidence_json, counter_evidence_json, ai_call_id, created_at,
  resolved_at, resolved_by_override_id
)
SELECT review_id, dataset_id, ticker, status, reason, current_bucket_id,
  ai_suggestion_bucket_id, confidence, auto_accept_threshold,
  evidence_json, counter_evidence_json, ai_call_id, created_at,
  resolved_at, resolved_by_override_id
FROM classification_review_queue;

DROP TABLE classification_review_queue;
ALTER TABLE classification_review_queue_new RENAME TO classification_review_queue;

CREATE INDEX IF NOT EXISTS idx_review_status_created ON classification_review_queue(dataset_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_review_ticker ON classification_review_queue(ticker);

PRAGMA foreign_keys = ON;
