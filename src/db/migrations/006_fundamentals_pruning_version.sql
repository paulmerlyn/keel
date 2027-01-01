-- Record the pruning version of each cached fundamentals payload.
--
-- A full SEC companyfacts payload carries hundreds of XBRL concepts and every
-- historical period. Keel's fact computation reads a handful, so the cache now
-- stores a pruned, versioned payload. The version column lets a later pruning
-- change tell an old row from a current one and refetch when it matters.
--
-- Existing rows keep their full payload and are marked version 0, meaning
-- "unpruned". They still compute the same facts; the next refresh replaces
-- them with a pruned copy.

ALTER TABLE fundamentals ADD COLUMN pruning_version INTEGER NOT NULL DEFAULT 0;
