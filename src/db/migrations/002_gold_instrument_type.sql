-- Widen the instrument_type CHECK constraint to allow a gold-specific type.
--
-- Gold ETFs are diversifiers and are exempt from the single-name cap, but
-- they are not bond funds. A distinct type lets the deterministic rule file
-- them into diversifiers without pretending they are bonds.
--
-- SQLite cannot alter a CHECK constraint in place, so the table is rebuilt.

PRAGMA foreign_keys = OFF;

CREATE TABLE instruments_new (
  ticker TEXT PRIMARY KEY,
  name TEXT,
  instrument_type TEXT CHECK (instrument_type IN (
    'us_operating_company','foreign_adr','etf','etf_gold',
    'money_market_fund','bond_fund','other'
  )),
  cik TEXT,
  exchange TEXT,
  currency TEXT NOT NULL DEFAULT 'USD',
  themes_json TEXT NOT NULL DEFAULT '[]',
  sector TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO instruments_new(
  ticker, name, instrument_type, cik, exchange, currency, themes_json, sector, created_at, updated_at
)
SELECT ticker, name, instrument_type, cik, exchange, currency, themes_json, sector, created_at, updated_at
FROM instruments;

DROP TABLE instruments;
ALTER TABLE instruments_new RENAME TO instruments;

PRAGMA foreign_keys = ON;
