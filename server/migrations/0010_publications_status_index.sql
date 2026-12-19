-- Speeds up the every-minute cron fast-path check for scheduled or stale publishing rows.
CREATE INDEX IF NOT EXISTS publications_status ON publications(status);
