-- Step 8 deterministic earnings-durability scorecards.
--
-- Results are immutable snapshots. Recalculation inserts a new row so the
-- inputs, policy version, and scoring implementation remain auditable.

CREATE TABLE scorecards (
  scorecard_id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL REFERENCES datasets(dataset_id),
  ticker TEXT NOT NULL REFERENCES instruments(ticker),
  computed_at TEXT NOT NULL,
  profile_version INTEGER NOT NULL REFERENCES policy_profiles(profile_version),
  policy_version INTEGER NOT NULL,
  computation_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('scored','data_gap','not_applicable')),
  score REAL CHECK (score IS NULL OR (score >= 0 AND score <= 100)),
  traffic_light TEXT CHECK (traffic_light IS NULL OR traffic_light IN ('green','amber','red')),
  confidence REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  confidence_inputs_json TEXT NOT NULL CHECK (json_valid(confidence_inputs_json)),
  provenance_json TEXT NOT NULL CHECK (json_valid(provenance_json)),
  tests_json TEXT NOT NULL CHECK (json_valid(tests_json)),
  data_gaps_json TEXT NOT NULL CHECK (json_valid(data_gaps_json)),
  result_json TEXT NOT NULL CHECK (json_valid(result_json))
);

CREATE INDEX idx_scorecards_latest
  ON scorecards(dataset_id, ticker, computed_at DESC, scorecard_id DESC);

CREATE TRIGGER scorecards_are_immutable_update
BEFORE UPDATE ON scorecards
BEGIN
  SELECT RAISE(ABORT, 'scorecards are append-only');
END;

CREATE TRIGGER scorecards_are_immutable_delete
BEFORE DELETE ON scorecards
BEGIN
  SELECT RAISE(ABORT, 'scorecards are append-only');
END;
