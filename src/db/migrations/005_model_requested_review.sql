-- Add the model_requested_review reason to the review queue.
--
-- AI-1 can ask for a human decision even when its confidence is high and the
-- facts are fresh. That is a distinct reason from low confidence, so it gets
-- its own value rather than being folded into low_confidence.
--
-- SQLite cannot alter a CHECK constraint in place, so the table is rebuilt.

PRAGMA foreign_keys = OFF;

CREATE TABLE classification_review_queue_new (
  review_id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL REFERENCES datasets(dataset_id),
  ticker TEXT NOT NULL REFERENCES instruments(ticker),
  status TEXT NOT NULL CHECK (status IN ('open','resolved','dismissed','superseded')),
  reason TEXT NOT NULL CHECK (reason IN (
    'low_confidence','invalid_ai_output','ai_unavailable','ambiguous_instrument',
    'rule_conflict','data_gap','stale_data','pe_near_ceiling','negative_earnings',
    'foreign_filer','model_requested_review'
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
