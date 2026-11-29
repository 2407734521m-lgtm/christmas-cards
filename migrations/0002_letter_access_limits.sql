ALTER TABLE letters ADD COLUMN max_opens INTEGER;
ALTER TABLE letters ADD COLUMN open_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE letters ADD COLUMN expires_at TEXT;

-- Preserve the fact that pre-migration letters were opened once.
UPDATE letters SET open_count = 1 WHERE opened_at IS NOT NULL AND open_count = 0;
