-- Widen the classification method CHECK constraint to allow a registry hint.
--
-- A registry bucket hint is neither a deterministic rule nor a manual label:
-- it is a per-symbol decision recorded in the instrument registry. Storing it
-- as 'deterministic_rule' would claim a rule fired, and as 'user_override'
-- would claim Paul labeled it. A distinct method keeps the audit trail honest.
--
-- SQLite cannot alter a CHECK constraint in place, so the table is rebuilt.

PRAGMA foreign_keys = OFF;

CREATE TABLE classifications_new (
  classification_id TEXT PRIMARY KEY,
  ticker TEXT NOT NULL REFERENCES instruments(ticker),
  dataset_id TEXT NOT NULL REFERENCES datasets(dataset_id),
  bucket_id TEXT NOT NULL CHECK (bucket_id IN ('fits_preference','quality_expensive','diversifiers','speculative_tail','cash','unclassified')),
  method TEXT NOT NULL CHECK (method IN ('deterministic_rule','registry_hint','ai','user_override','unclassified')),
  confidence REAL CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  evidence_json TEXT NOT NULL DEFAULT '[]',
  counter_evidence_json TEXT NOT NULL DEFAULT '[]',
  model TEXT,
  prompt_version TEXT,
  ai_call_id TEXT REFERENCES ai_calls(ai_call_id),
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  created_at TEXT NOT NULL
);

INSERT INTO classifications_new(
  classification_id, ticker, dataset_id, bucket_id, method, confidence,
  evidence_json, counter_evidence_json, model, prompt_version, ai_call_id,
  effective_from, effective_to, created_at
)
SELECT classification_id, ticker, dataset_id, bucket_id, method, confidence,
  evidence_json, counter_evidence_json, model, prompt_version, ai_call_id,
  effective_from, effective_to, created_at
FROM classifications;

DROP TABLE classifications;
ALTER TABLE classifications_new RENAME TO classifications;

CREATE INDEX IF NOT EXISTS idx_classifications_current ON classifications(dataset_id, ticker, effective_to);
CREATE INDEX IF NOT EXISTS idx_classifications_bucket ON classifications(bucket_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_classifications_one_current ON classifications(dataset_id, ticker) WHERE effective_to IS NULL;

PRAGMA foreign_keys = ON;
