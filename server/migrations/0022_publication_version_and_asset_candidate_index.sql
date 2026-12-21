-- Optimistic-lock token for studio_publications: every write bumps it, conditional writes compare it.
ALTER TABLE studio_publications ADD COLUMN version INTEGER NOT NULL DEFAULT 0;

-- CandidatesService lists the assets of the shown ideas by candidate_id instead of loading every asset.
CREATE INDEX IF NOT EXISTS studio_idea_assets_candidate ON studio_idea_assets(candidate_id, created_at DESC, id);
