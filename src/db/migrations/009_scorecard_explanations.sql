-- Step 9 on-demand scorecard explanations.
--
-- Explanations are attached to one immutable scorecard version. Recomputing
-- creates a new scorecard ID, so its explanation starts empty without
-- mutating the historical result.

CREATE TABLE scorecard_explanations (
  scorecard_id TEXT PRIMARY KEY REFERENCES scorecards(scorecard_id),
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

CREATE TRIGGER scorecard_explanations_are_immutable_update
BEFORE UPDATE ON scorecard_explanations
BEGIN
  SELECT RAISE(ABORT, 'scorecard explanations are append-only');
END;

CREATE TRIGGER scorecard_explanations_are_immutable_delete
BEFORE DELETE ON scorecard_explanations
BEGIN
  SELECT RAISE(ABORT, 'scorecard explanations are append-only');
END;
