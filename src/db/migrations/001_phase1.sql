PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS datasets (
  dataset_id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('real','demo')),
  dataset_version TEXT NOT NULL,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  retired_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_datasets_source ON datasets(source);
CREATE INDEX IF NOT EXISTS idx_datasets_retired_at ON datasets(retired_at);

CREATE TABLE IF NOT EXISTS imports (
  import_id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL REFERENCES datasets(dataset_id),
  status TEXT NOT NULL CHECK (status IN ('preview','committed','rejected','superseded')),
  as_of_date TEXT NOT NULL,
  file_name_local TEXT,
  file_sha256 TEXT NOT NULL,
  raw_file_path_local TEXT,
  row_count INTEGER NOT NULL CHECK (row_count >= 0),
  warnings_json TEXT NOT NULL DEFAULT '[]',
  diff_json TEXT NOT NULL DEFAULT '{}',
  idempotency_key TEXT UNIQUE,
  request_hash TEXT,
  created_at TEXT NOT NULL,
  committed_at TEXT,
  snapshot_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_imports_dataset_date ON imports(dataset_id, as_of_date);
CREATE INDEX IF NOT EXISTS idx_imports_dataset_hash ON imports(dataset_id, file_sha256);
CREATE INDEX IF NOT EXISTS idx_imports_status ON imports(status);

CREATE TABLE IF NOT EXISTS accounts (
  account_id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL REFERENCES datasets(dataset_id),
  label TEXT NOT NULL,
  account_type TEXT NOT NULL,
  source_ref_hash TEXT,
  created_at TEXT NOT NULL,
  retired_at TEXT,
  UNIQUE(dataset_id, label)
);

CREATE TABLE IF NOT EXISTS instruments (
  ticker TEXT PRIMARY KEY,
  name TEXT,
  instrument_type TEXT CHECK (instrument_type IN ('us_operating_company','foreign_adr','etf','money_market_fund','bond_fund','other')),
  cik TEXT,
  exchange TEXT,
  currency TEXT NOT NULL DEFAULT 'USD',
  themes_json TEXT NOT NULL DEFAULT '[]',
  sector TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS positions (
  position_id TEXT PRIMARY KEY,
  import_id TEXT NOT NULL REFERENCES imports(import_id),
  dataset_id TEXT NOT NULL REFERENCES datasets(dataset_id),
  account_id TEXT NOT NULL REFERENCES accounts(account_id),
  ticker TEXT NOT NULL REFERENCES instruments(ticker),
  as_of_date TEXT NOT NULL,
  shares REAL NOT NULL,
  price_usd_microdollars INTEGER,
  market_value_usd_cents INTEGER NOT NULL,
  cost_basis_usd_cents INTEGER,
  weight_pct REAL NOT NULL,
  source_row_number INTEGER,
  created_at TEXT NOT NULL,
  UNIQUE(import_id, account_id, ticker)
);
CREATE INDEX IF NOT EXISTS idx_positions_dataset_date ON positions(dataset_id, as_of_date);
CREATE INDEX IF NOT EXISTS idx_positions_ticker ON positions(ticker);
CREATE INDEX IF NOT EXISTS idx_positions_account ON positions(account_id);

CREATE TABLE IF NOT EXISTS ai_calls (
  ai_call_id TEXT PRIMARY KEY,
  ai_point TEXT NOT NULL,
  dataset_id TEXT REFERENCES datasets(dataset_id),
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  temperature REAL NOT NULL,
  context_tokens INTEGER NOT NULL,
  input_hash TEXT NOT NULL,
  input_json_local TEXT,
  output_json TEXT,
  raw_output_local TEXT,
  schema_valid INTEGER NOT NULL CHECK (schema_valid IN (0,1)),
  evidence_check TEXT NOT NULL CHECK (evidence_check IN ('passed','failed','not_applicable')),
  number_check TEXT NOT NULL CHECK (number_check IN ('passed','failed','not_applicable')),
  confidence REAL CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  latency_ms INTEGER,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  status TEXT NOT NULL,
  error_code TEXT,
  error_message TEXT,
  fix_hint TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_calls_point_created ON ai_calls(ai_point, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_calls_model ON ai_calls(model);
CREATE INDEX IF NOT EXISTS idx_ai_calls_prompt ON ai_calls(prompt_version);
CREATE INDEX IF NOT EXISTS idx_ai_calls_status ON ai_calls(status);

CREATE TABLE IF NOT EXISTS classifications (
  classification_id TEXT PRIMARY KEY,
  ticker TEXT NOT NULL REFERENCES instruments(ticker),
  dataset_id TEXT NOT NULL REFERENCES datasets(dataset_id),
  bucket_id TEXT NOT NULL CHECK (bucket_id IN ('fits_preference','quality_expensive','diversifiers','speculative_tail','cash','unclassified')),
  method TEXT NOT NULL CHECK (method IN ('deterministic_rule','ai','user_override','unclassified')),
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
CREATE INDEX IF NOT EXISTS idx_classifications_current ON classifications(dataset_id, ticker, effective_to);
CREATE INDEX IF NOT EXISTS idx_classifications_bucket ON classifications(bucket_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_classifications_one_current ON classifications(dataset_id, ticker) WHERE effective_to IS NULL;

CREATE TABLE IF NOT EXISTS policy_profiles (
  profile_version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  params_json TEXT NOT NULL CHECK (json_valid(params_json)),
  parent_version INTEGER REFERENCES policy_profiles(profile_version),
  is_preset INTEGER NOT NULL DEFAULT 0 CHECK (is_preset IN (0,1)),
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0,1)),
  change_reason TEXT,
  created_at TEXT NOT NULL,
  applied_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_policy_profiles_one_active ON policy_profiles(active) WHERE active = 1;
CREATE INDEX IF NOT EXISTS idx_policy_profiles_parent ON policy_profiles(parent_version);

CREATE TABLE IF NOT EXISTS config_audit (
  config_audit_id TEXT PRIMARY KEY,
  profile_version INTEGER NOT NULL REFERENCES policy_profiles(profile_version),
  parameter_name TEXT,
  old_value_json TEXT,
  new_value_json TEXT,
  actor TEXT NOT NULL CHECK (actor IN ('user','system','migration','preset_seed')),
  reason TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_config_audit_profile ON config_audit(profile_version);
CREATE INDEX IF NOT EXISTS idx_config_audit_parameter ON config_audit(parameter_name);
CREATE INDEX IF NOT EXISTS idx_config_audit_created ON config_audit(created_at);

CREATE TABLE IF NOT EXISTS conformity_snapshots (
  snapshot_id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL REFERENCES datasets(dataset_id),
  import_id TEXT REFERENCES imports(import_id),
  profile_version INTEGER NOT NULL REFERENCES policy_profiles(profile_version),
  policy_version INTEGER NOT NULL,
  as_of_at TEXT NOT NULL,
  compare_to_snapshot_id TEXT REFERENCES conformity_snapshots(snapshot_id),
  score REAL NOT NULL CHECK (score >= 0 AND score <= 100),
  total_value_usd_cents INTEGER NOT NULL,
  buckets_json TEXT NOT NULL,
  explanation_text TEXT,
  explanation_source TEXT CHECK (explanation_source IN ('ai','template')),
  explanation_model TEXT,
  explanation_prompt_version TEXT,
  numbers_verified INTEGER CHECK (numbers_verified IN (0,1)),
  ai_status TEXT NOT NULL,
  ai_unavailable_reason TEXT,
  fix_hint TEXT,
  audit_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_snapshots_dataset_date ON conformity_snapshots(dataset_id, as_of_at);
CREATE INDEX IF NOT EXISTS idx_snapshots_profile ON conformity_snapshots(profile_version);

CREATE TABLE IF NOT EXISTS conformity_violations (
  violation_id TEXT PRIMARY KEY,
  snapshot_id TEXT NOT NULL REFERENCES conformity_snapshots(snapshot_id),
  rule_id TEXT NOT NULL,
  bucket_id TEXT,
  severity TEXT CHECK (severity IN ('info','warn','critical')),
  weight_pct REAL,
  min_pct REAL,
  max_pct REAL,
  distance_pp REAL NOT NULL CHECK (distance_pp >= 0),
  points_lost REAL NOT NULL CHECK (points_lost >= 0),
  positions_json TEXT NOT NULL DEFAULT '[]',
  days_open INTEGER,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_violations_snapshot ON conformity_violations(snapshot_id);
CREATE INDEX IF NOT EXISTS idx_violations_rule ON conformity_violations(rule_id);

CREATE TABLE IF NOT EXISTS drift_entries (
  drift_id TEXT PRIMARY KEY,
  snapshot_id TEXT NOT NULL REFERENCES conformity_snapshots(snapshot_id),
  compare_to_snapshot_id TEXT REFERENCES conformity_snapshots(snapshot_id),
  bucket_id TEXT NOT NULL,
  total_pp REAL NOT NULL,
  price_pp REAL NOT NULL,
  trade_pp REAL NOT NULL,
  income_pp REAL NOT NULL,
  reclassification_pp REAL NOT NULL,
  top_contributors_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_drift_one_bucket ON drift_entries(snapshot_id, bucket_id);

CREATE TABLE IF NOT EXISTS audit_log (
  audit_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  dataset_id TEXT REFERENCES datasets(dataset_id),
  actor TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  summary TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  idempotency_key TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_event ON audit_log(event_type);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity_type, entity_id);

CREATE TABLE IF NOT EXISTS classification_review_queue (
  review_id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL REFERENCES datasets(dataset_id),
  ticker TEXT NOT NULL REFERENCES instruments(ticker),
  status TEXT NOT NULL CHECK (status IN ('open','resolved','dismissed','superseded')),
  reason TEXT NOT NULL CHECK (reason IN ('low_confidence','invalid_ai_output','ai_unavailable','ambiguous_instrument','rule_conflict')),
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
CREATE INDEX IF NOT EXISTS idx_review_status_created ON classification_review_queue(dataset_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_review_ticker ON classification_review_queue(ticker);

CREATE TABLE IF NOT EXISTS classification_overrides (
  override_id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL REFERENCES datasets(dataset_id),
  ticker TEXT NOT NULL REFERENCES instruments(ticker),
  bucket_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  previous_bucket_id TEXT,
  previous_ai_bucket_id TEXT,
  previous_ai_confidence REAL CHECK (previous_ai_confidence IS NULL OR (previous_ai_confidence >= 0 AND previous_ai_confidence <= 1)),
  remember_as_eval_label INTEGER NOT NULL DEFAULT 1 CHECK (remember_as_eval_label IN (0,1)),
  effective_from TEXT NOT NULL,
  expires_at TEXT,
  superseded_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_overrides_ticker_superseded ON classification_overrides(dataset_id, ticker, superseded_at);
CREATE INDEX IF NOT EXISTS idx_overrides_bucket ON classification_overrides(bucket_id);
