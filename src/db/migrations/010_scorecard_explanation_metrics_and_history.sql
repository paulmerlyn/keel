-- AI-10 request metrics are content-free. Model output remains in the
-- scorecard explanation store, not in the AI-call audit log.
ALTER TABLE ai_calls ADD COLUMN queue_wait_ms INTEGER NOT NULL DEFAULT 0
  CHECK (queue_wait_ms >= 0);
ALTER TABLE ai_calls ADD COLUMN validation_attempt INTEGER NOT NULL DEFAULT 1
  CHECK (validation_attempt >= 1);
ALTER TABLE ai_calls ADD COLUMN output_length INTEGER NOT NULL DEFAULT 0
  CHECK (output_length >= 0);

-- Keep prior explanations immutable while allowing a stale model/prompt
-- explanation to be superseded by a new append-only version.
CREATE TABLE scorecard_explanation_versions (
  explanation_id TEXT PRIMARY KEY,
  scorecard_id TEXT NOT NULL REFERENCES scorecards(scorecard_id),
  text TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('ai','template')),
  model TEXT,
  prompt_version TEXT,
  cited_fact_ids_json TEXT NOT NULL CHECK (json_valid(cited_fact_ids_json)),
  numbers_verified INTEGER NOT NULL CHECK (numbers_verified IN (0,1)),
  ai_call_id TEXT REFERENCES ai_calls(ai_call_id),
  ai_unavailable_reason TEXT,
  fix_hint TEXT,
  created_at TEXT NOT NULL,
  CHECK (
    (source = 'ai' AND model IS NOT NULL AND prompt_version IS NOT NULL AND ai_call_id IS NOT NULL)
    OR
    (source = 'template' AND model IS NULL AND prompt_version IS NULL)
  )
);
CREATE INDEX idx_scorecard_explanation_versions_latest
  ON scorecard_explanation_versions(scorecard_id, created_at DESC, explanation_id DESC);

INSERT INTO scorecard_explanation_versions(
  explanation_id, scorecard_id, text, source, model, prompt_version,
  cited_fact_ids_json, numbers_verified, ai_call_id, ai_unavailable_reason,
  fix_hint, created_at
)
SELECT
  'legacy_' || scorecard_id, scorecard_id, text, source, model, prompt_version,
  cited_fact_ids_json, numbers_verified, ai_call_id, ai_unavailable_reason,
  fix_hint, created_at
FROM scorecard_explanations;

CREATE TRIGGER scorecard_explanation_versions_are_immutable_update
BEFORE UPDATE ON scorecard_explanation_versions
BEGIN
  SELECT RAISE(ABORT, 'scorecard explanation versions are append-only');
END;

CREATE TRIGGER scorecard_explanation_versions_are_immutable_delete
BEFORE DELETE ON scorecard_explanation_versions
BEGIN
  SELECT RAISE(ABORT, 'scorecard explanation versions are append-only');
END;
