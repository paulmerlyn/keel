-- Sector evidence for AI-1.
--
-- The SEC assigns every filer a Standard Industrial Classification code and a
-- plain-English description. Both are cached alongside the fundamentals so the
-- sector fact is computed deterministically and a missing SIC is an explicit
-- data gap rather than a guess.
--
-- Existing rows keep NULL for both columns and are refetched on the next
-- refresh, which is the same path a pruning-version bump takes.

ALTER TABLE fundamentals ADD COLUMN sic_code INTEGER;
ALTER TABLE fundamentals ADD COLUMN sic_description TEXT;
