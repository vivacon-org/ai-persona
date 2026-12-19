-- Rename studio_assets to studio_idea_assets for consistency with studio_idea_slides and studio_publication_assets.
ALTER TABLE studio_assets RENAME TO studio_idea_assets;
DROP INDEX IF EXISTS studio_assets_created_at;
CREATE INDEX IF NOT EXISTS studio_idea_assets_created_at ON studio_idea_assets(created_at DESC, id);
